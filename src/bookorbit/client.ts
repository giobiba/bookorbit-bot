// BookOrbit API client, written against BookOrbit v3.12.0. Every HTTP call goes through a SafeFetch
// (./safety.ts), so the read-only and dry-run switches always apply.
//
// Errors:
//   - 404 on a lookup by id: BookOrbitNotFoundError (./api.ts).
//   - 429: waits for Retry-After and tries again, up to MAX_RATE_LIMIT_RETRIES times, then throws
//     BookOrbitHttpError with status 429. BookOrbit v3.12.0 only rate-limits sign-in and AI routes, none
//     of which the bot calls, so this is for a proxy in front of BookOrbit or a later version.
//   - Any other non-2xx: BookOrbitHttpError (./errors.ts), with BookOrbit's errorCode when it sends one.
//   - A 2xx with an unexpected body: BookOrbitResponseError, so a changed API fails loudly.
//   - No answer within REQUEST_TIMEOUT_MS: fetch's TimeoutError.
//
// Caching: the bot's library list and getMe for LIBRARY_CACHE_MS, and each member's libraries for
// MEMBER_LIBRARY_CACHE_MS, short so that access taken away in BookOrbit applies within a minute. Books,
// searches and user lookups are never cached: the bot edits and deletes books itself.
import { z } from 'zod';

import { logger } from '../shared/logger.js';
import { notImplementedAsync } from '../shared/not-implemented.js';
import type {
  Book,
  BookOrbitApi,
  BookPage,
  BookRequest,
  BookUpdate,
  Library,
  ListBooksOptions,
  NewBookRequest,
  RecentBook,
  SearchOptions,
  User,
  UserLibrary,
} from './api.js';
import { ACCESS_LEVELS, BookOrbitNotFoundError } from './api.js';
import { BookOrbitHttpError, BookOrbitResponseError } from './errors.js';
import type { SafeFetch } from './safety.js';
import { TtlCache } from './ttl-cache.js';

export interface BookOrbitClientOptions {
  /** Server root, such as http://localhost:3100. */
  baseUrl: string;
  apiKey: string;
  /** Made by createSafeFetch; plain fetch is refused so the read-only and dry-run guards always apply. */
  fetch: SafeFetch;
  /** How long to wait for each answer. Default REQUEST_TIMEOUT_MS. */
  timeoutMs?: number;
}

export const REQUEST_TIMEOUT_MS = 10_000;
export const MAX_RATE_LIMIT_RETRIES = 2;
/** Longest wait for one retry, whatever Retry-After says, so a member never waits minutes. */
export const MAX_RETRY_WAIT_MS = 10_000;
/** Wait before a retry when a 429 has no usable Retry-After. */
const DEFAULT_RETRY_WAIT_MS = 1_000;
/** Most books one search returns. */
export const SEARCH_PAGE_SIZE = 50;
/** Page asked for when searching several libraries, before keeping the wanted ones (BookOrbit's maximum). */
export const BROAD_SEARCH_PAGE_SIZE = 200;
/** Most pages one several-library search reads (1,000 books), so a rare match can't keep it going. */
export const MAX_BROAD_SEARCH_PAGES = 5;
/** Users per page when looking a user up by email (BookOrbit's maximum). */
const USER_PAGE_SIZE = 100;
/** How long the bot's own account and library list are reused. */
export const LIBRARY_CACHE_MS = 5 * 60_000;
/** How long one member's libraries and access levels are reused. */
export const MEMBER_LIBRARY_CACHE_MS = 60_000;
/** BookOrbit refuses longer quick-search text. */
export const MAX_QUERY_LENGTH = 200;

// What BookOrbit v3.12.0 sends, narrowed to the fields the bot reads. Unknown fields are ignored.
const userSchema = z.object({
  id: z.number(),
  username: z.string(),
  email: z.string().nullish(),
  isSuperuser: z.boolean(),
  permissions: z.array(z.string()).default([]),
});
const userPageSchema = z.object({ users: z.array(userSchema), total: z.number() });
const librariesSchema = z.array(z.object({ id: z.number(), name: z.string() }));
const libraryGrantsSchema = z.array(z.object({ libraryId: z.number(), accessLevel: z.enum(ACCESS_LEVELS) }));
const bookCardSchema = z.object({
  id: z.number(),
  libraryId: z.number().optional(),
  title: z.string().nullable(),
  authors: z.array(z.string()),
});
const booksPageSchema = z.object({ items: z.array(bookCardSchema), total: z.number() });
const listedPageSchema = z.object({
  items: z.array(
    bookCardSchema.extend({
      libraryId: z.number(),
      publishedYear: z.number().nullish(),
      files: z.array(z.object({ format: z.string().nullish() })).default([]),
      hasCover: z.boolean().default(false),
    }),
  ),
  total: z.number(),
});
const recentBooksSchema = z.object({
  books: z.array(bookCardSchema.extend({ libraryId: z.number(), addedAt: z.string() })),
});
const bookDetailSchema = z.object({
  id: z.number(),
  libraryId: z.number(),
  title: z.string().nullable(),
  authors: z.array(z.object({ name: z.string() })),
});

type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';

interface RequestOptions {
  query?: Record<string, string | number>;
  body?: unknown;
  /** Turns a 404 into BookOrbitNotFoundError for this record. */
  notFound?: { kind: BookOrbitNotFoundError['kind']; id: number };
}

interface Answer {
  /** The parsed JSON body; undefined when there is none. */
  data: unknown;
  /** True when dry-run answered instead of BookOrbit. */
  dryRun: boolean;
}

export class BookOrbitClient implements BookOrbitApi {
  // Private, so logging or inspecting the client never prints the API key.
  readonly #options: BookOrbitClientOptions;
  readonly #me = new TtlCache<'me', User>(LIBRARY_CACHE_MS);
  readonly #botLibraryCache = new TtlCache<'libraries', Library[]>(LIBRARY_CACHE_MS);
  readonly #memberLibraries = new TtlCache<number, UserLibrary[]>(MEMBER_LIBRARY_CACHE_MS);

  constructor(options: BookOrbitClientOptions) {
    this.#options = options;
  }

  async getMe(): Promise<User> {
    const me = await this.#me.get('me', async () => toUser(await this.#get('/auth/me', userSchema)));
    return structuredClone(me);
  }

  async findUserByEmail(email: string): Promise<User | undefined> {
    // BookOrbit's search also matches names and usernames, and ignores case. An exact email wins; otherwise
    // one that differs only in case, as long as only one user has it.
    const wanted = email.toLowerCase();
    const sameIgnoringCase: z.infer<typeof userSchema>[] = [];
    // BookOrbit v3.12.0 counts pages from 0 (server/src/modules/user/dto/list-users.dto.ts: page = 0, Min(0),
    // offset = page * pageSize in user.repository.ts).
    for (let page = 0; ; page++) {
      const result = await this.#get('/users', userPageSchema, {
        query: { search: email, page, pageSize: USER_PAGE_SIZE },
      });
      const exact = result.users.find((u) => u.email === email);
      if (exact) return toUser(exact);
      sameIgnoringCase.push(...result.users.filter((u) => u.email?.toLowerCase() === wanted));
      if (result.users.length < USER_PAGE_SIZE || (page + 1) * USER_PAGE_SIZE >= result.total) break;
    }
    return sameIgnoringCase.length === 1 ? toUser(sameIgnoringCase[0]) : undefined;
  }

  async listLibraries(userId: number): Promise<UserLibrary[]> {
    const libraries = await this.#memberLibraries.get(userId, () => this.#loadLibraries(userId));
    return structuredClone(libraries);
  }

  /** Forgets everything cached, such as after an admin changed libraries or access in BookOrbit. */
  clearCache(): void {
    this.#me.clear();
    this.#botLibraryCache.clear();
    this.#memberLibraries.clear();
  }

  async #loadLibraries(userId: number): Promise<UserLibrary[]> {
    const notFound = { kind: 'user', id: userId } as const;
    const user = await this.#get(`/users/${userId}`, userSchema, { notFound });
    const visible = await this.#botLibraries();
    // A superuser opens every library and has no per-library grants.
    if (user.isSuperuser) return visible.map((l) => ({ ...l, accessLevel: 'owner' }));

    const grants = await this.#get(`/users/${userId}/library-access`, libraryGrantsSchema, { notFound });
    const byId = new Map(visible.map((l) => [l.id, l]));
    const hidden = grants.filter((g) => !byId.has(g.libraryId)).map((g) => g.libraryId);
    if (hidden.length > 0) {
      logger.warn({ userId, libraryIds: hidden }, "libraries left out: the bot's account cannot open them");
    }
    return grants.flatMap((g) => {
      const library = byId.get(g.libraryId);
      return library ? [{ ...library, accessLevel: g.accessLevel }] : [];
    });
  }

  async searchBooks(query: string, { libraryIds }: SearchOptions): Promise<Book[]> {
    if (libraryIds.length === 0) return [];
    const q = query.trim().slice(0, MAX_QUERY_LENGTH);
    if (libraryIds.length === 1) return this.#searchOneLibrary(q, libraryIds[0]);
    return this.#searchSeveralLibraries(q, new Set(libraryIds));
  }

  /** One library, by id: BookOrbit's per-library search. */
  async #searchOneLibrary(q: string, libraryId: number): Promise<Book[]> {
    // BookOrbit refuses a library the bot can't open with 403; leave it out instead, like several-library
    // search does. Read the list again once in case the library is new.
    const opens = (libraries: Library[]): boolean => libraries.some((l) => l.id === libraryId);
    if (!opens(await this.#botLibraries()) && !opens(await this.#freshBotLibraries())) return [];
    const page = await this.#send('POST', `/libraries/${libraryId}/books`, booksPageSchema, {
      body: searchBody(q, SEARCH_PAGE_SIZE),
    });
    return page.items.map((card) => toBook(card, card.libraryId ?? libraryId));
  }

  /**
   * Several libraries: BookOrbit's search across every library the bot can open, keeping the wanted ones.
   * Its library filter only matches names, which can change, so the client filters by id itself, reading
   * further pages until it has a full page of matches, the results run out, or MAX_BROAD_SEARCH_PAGES.
   */
  async #searchSeveralLibraries(q: string, wanted: Set<number>): Promise<Book[]> {
    const books: Book[] = [];
    for (let page = 0; page < MAX_BROAD_SEARCH_PAGES; page++) {
      const result = await this.#send('POST', '/books/query', booksPageSchema, {
        body: searchBody(q, BROAD_SEARCH_PAGE_SIZE, page),
      });
      for (const card of result.items) {
        if (card.libraryId !== undefined && wanted.has(card.libraryId))
          books.push(toBook(card, card.libraryId));
      }
      const done =
        result.items.length < BROAD_SEARCH_PAGE_SIZE || (page + 1) * BROAD_SEARCH_PAGE_SIZE >= result.total;
      if (books.length >= SEARCH_PAGE_SIZE || done) break;
    }
    return books.slice(0, SEARCH_PAGE_SIZE);
  }

  async listBooks(options: ListBooksOptions): Promise<BookPage> {
    const { libraryId, page, pageSize, addedWithinDays } = options;
    if (libraryId !== undefined) {
      // As in #searchOneLibrary: a library the bot can't open is empty, not a 403.
      const opens = (libraries: Library[]): boolean => libraries.some((l) => l.id === libraryId);
      if (!opens(await this.#botLibraries()) && !opens(await this.#freshBotLibraries())) {
        return { books: [], total: 0 };
      }
    }
    const query = (options.query ?? '').trim().slice(0, MAX_QUERY_LENGTH);
    // BookOrbit's quick search does not look at ISBNs, so those are asked for by rule.
    const isbn = asIsbn(query);
    const rules = [
      ...(isbn === undefined ? [] : [{ type: 'rule', field: 'isbn', operator: 'eq', value: isbn }]),
      ...(addedWithinDays === undefined
        ? []
        : [{ type: 'rule', field: 'addedAt', operator: 'withinLast', value: addedWithinDays }]),
    ];
    const path = libraryId === undefined ? '/books/query' : `/libraries/${libraryId}/books`;
    const ask = (text: string, filter: typeof rules): Promise<z.infer<typeof listedPageSchema>> =>
      this.#send('POST', path, listedPageSchema, {
        body: {
          ...(text === '' ? {} : { q: text }),
          ...(filter.length === 0 ? {} : { filter: { type: 'group', join: 'AND', rules: filter } }),
          sort: [{ field: 'addedAt', dir: 'desc' }],
          pagination: { page, size: pageSize },
        },
      });
    let result = await ask(isbn === undefined ? query : '', rules);
    // No book has that ISBN: the digits may be a title.
    if (isbn !== undefined && result.total === 0) {
      result = await ask(
        query,
        rules.filter((r) => r.field !== 'isbn'),
      );
    }
    return {
      total: result.total,
      books: result.items.map((card) => ({
        ...toBook(card, card.libraryId),
        ...(card.publishedYear == null ? {} : { year: card.publishedYear }),
        formats: [...new Set(card.files.flatMap((f) => (f.format == null ? [] : [f.format])))],
        hasCover: card.hasCover,
      })),
    };
  }

  async getThumbnail(bookId: number): Promise<Uint8Array | undefined> {
    const { baseUrl, apiKey } = this.#options;
    const path = `/books/${bookId}/thumbnail`;
    const url = new URL(`${baseUrl.replace(/\/+$/, '')}/api/v1${path}`);
    const response = await this.#fetchRetrying(path, url, {
      method: 'GET',
      headers: { authorization: `Bearer ${apiKey}` },
    });
    if (response.ok) return new Uint8Array(await response.arrayBuffer());
    await response.body?.cancel();
    if (response.status === 404) return undefined;
    throw new BookOrbitHttpError(response.status, 'GET', path, undefined);
  }

  async countBooks(): Promise<number> {
    // A one-book page: only its `total` is used, which counts every library the bot can open.
    const page = await this.#send('POST', '/books/query', booksPageSchema, { body: searchBody('', 1) });
    return page.total;
  }

  async listRecentBooks(limit: number): Promise<RecentBook[]> {
    const row = await this.#get('/dashboard/scrollers/recently-added', recentBooksSchema, {
      query: { limit },
    });
    // `limit` is a request, not a promise: cut to it and keep the newest first.
    return row.books
      .map((card) => ({ ...toBook(card, card.libraryId), addedAt: card.addedAt }))
      .sort((a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt))
      .slice(0, limit);
  }

  async getBook(bookId: number): Promise<Book> {
    const detail = await this.#get(`/books/${bookId}`, bookDetailSchema, {
      notFound: { kind: 'book', id: bookId },
    });
    return {
      id: detail.id,
      libraryId: detail.libraryId,
      title: detail.title ?? '',
      authors: detail.authors.map((a) => a.name),
    };
  }

  async updateBook(bookId: number, update: BookUpdate): Promise<Book> {
    const body: BookUpdate = {};
    if (update.title !== undefined) body.title = update.title;
    if (update.authors !== undefined) body.authors = update.authors;
    const answer = await this.#request('PATCH', `/books/${bookId}/metadata`, {
      body,
      notFound: { kind: 'book', id: bookId },
    });
    const current = await this.getBook(bookId);
    // In dry-run nothing changed, so show what the book would look like.
    return answer.dryRun ? { ...current, ...body } : current;
  }

  async deleteBook(bookId: number): Promise<void> {
    const answer = await this.#request('DELETE', '/books', {
      body: { bookIds: [bookId] },
      notFound: { kind: 'book', id: bookId },
    });
    // Dry-run answers without asking BookOrbit; check the book exists, as a real delete would.
    if (answer.dryRun) await this.getBook(bookId);
  }

  createBookRequest(_userId: number, _request: NewBookRequest): Promise<BookRequest> {
    return notImplementedAsync('BookOrbitClient.createBookRequest (#69)');
  }

  listBookRequests(): Promise<BookRequest[]> {
    return notImplementedAsync('BookOrbitClient.listBookRequests (#69)');
  }

  cancelBookRequest(_requestId: number): Promise<void> {
    return notImplementedAsync('BookOrbitClient.cancelBookRequest (#69)');
  }

  /** Libraries the bot's own account can open. Callers must not change the result: it is cached. */
  #botLibraries(): Promise<Library[]> {
    return this.#botLibraryCache.get('libraries', () => this.#get('/libraries', librariesSchema));
  }

  #freshBotLibraries(): Promise<Library[]> {
    this.#botLibraryCache.clear();
    return this.#botLibraries();
  }

  #get<T>(path: string, schema: z.ZodType<T>, options?: RequestOptions): Promise<T> {
    return this.#send('GET', path, schema, options);
  }

  async #send<T>(
    method: HttpMethod,
    path: string,
    schema: z.ZodType<T>,
    options?: RequestOptions,
  ): Promise<T> {
    const { data } = await this.#request(method, path, options);
    const parsed = schema.safeParse(data);
    if (!parsed.success) throw new BookOrbitResponseError(method, path, { cause: parsed.error });
    return parsed.data;
  }

  async #request(method: HttpMethod, path: string, options: RequestOptions = {}): Promise<Answer> {
    const { baseUrl, apiKey } = this.#options;
    const url = new URL(`${baseUrl.replace(/\/+$/, '')}/api/v1${path}`);
    for (const [name, value] of Object.entries(options.query ?? {}))
      url.searchParams.set(name, String(value));
    const headers: Record<string, string> = { authorization: `Bearer ${apiKey}`, accept: 'application/json' };
    if (options.body !== undefined) headers['content-type'] = 'application/json';

    const response = await this.#fetchRetrying(path, url, {
      method,
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
    const data = await readJson(response);
    if (response.ok) return { data, dryRun: response.headers.get('x-bookorbit-dry-run') === '1' };
    if (response.status === 404 && options.notFound) {
      throw new BookOrbitNotFoundError(options.notFound.kind, options.notFound.id);
    }
    throw new BookOrbitHttpError(response.status, method, path, errorCodeOf(data));
  }

  /** One request, waiting and asking again on a 429. */
  async #fetchRetrying(path: string, url: URL, init: RequestInit & { method: string }): Promise<Response> {
    const { fetch, timeoutMs = REQUEST_TIMEOUT_MS } = this.#options;
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (response.status !== 429 || attempt >= MAX_RATE_LIMIT_RETRIES) return response;
      await response.body?.cancel();
      const waitMs = retryAfterMs(response.headers.get('retry-after'));
      logger.warn(
        { method: init.method, path, waitMs, attempt: attempt + 1 },
        'BookOrbit rate limit, retrying',
      );
      await sleep(waitMs);
    }
  }
}

/** A BookOrbit book query: title order, first page, with `q` only when there is text. */
function searchBody(q: string, size: number, page = 0): unknown {
  return {
    ...(q === '' ? {} : { q }),
    sort: [{ field: 'title', dir: 'asc' }],
    pagination: { page, size },
  };
}

/** The text as a bare ISBN-10 or ISBN-13, or undefined when it is not one. */
export function asIsbn(text: string): string | undefined {
  const bare = text.replace(/[\s-]/g, '').toUpperCase();
  return /^(\d{9}[\dX]|\d{13})$/.test(bare) ? bare : undefined;
}

function toBook(card: z.infer<typeof bookCardSchema>, libraryId: number): Book {
  return { id: card.id, libraryId, title: card.title ?? '', authors: card.authors };
}

function toUser(user: z.infer<typeof userSchema>): User {
  return {
    id: user.id,
    username: user.username,
    ...(user.email == null ? {} : { email: user.email }),
    isSuperuser: user.isSuperuser,
    // /auth/me lists a superuser's permissions as ['*']; isSuperuser already says that.
    permissions: user.permissions.filter((p) => p !== '*'),
  };
}

/** The body as JSON, or undefined when it is empty or not JSON (error pages, 204). */
async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text === '') return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function errorCodeOf(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null || !('errorCode' in body)) return undefined;
  return typeof body.errorCode === 'string' ? body.errorCode : undefined;
}

/** Retry-After in seconds or as a date, capped at MAX_RETRY_WAIT_MS. */
export function retryAfterMs(header: string | null, now = Date.now()): number {
  if (header === null || header.trim() === '') return DEFAULT_RETRY_WAIT_MS;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - now;
  if (Number.isNaN(ms)) return DEFAULT_RETRY_WAIT_MS;
  return Math.min(Math.max(ms, 0), MAX_RETRY_WAIT_MS);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
