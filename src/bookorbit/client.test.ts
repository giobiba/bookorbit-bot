import { inspect } from 'node:util';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { BookOrbitNotFoundError } from './api.js';
import {
  BookOrbitClient,
  BROAD_SEARCH_PAGE_SIZE,
  LIBRARY_CACHE_MS,
  MAX_BROAD_SEARCH_PAGES,
  MAX_RETRY_WAIT_MS,
  MEMBER_LIBRARY_CACHE_MS,
  retryAfterMs,
  SEARCH_PAGE_SIZE,
} from './client.js';
import { BookOrbitHttpError, BookOrbitResponseError } from './errors.js';
import type { FetchLike, SafetyOptions } from './safety.js';
import { createSafeFetch, ReadOnlyModeError } from './safety.js';

const BASE = 'http://localhost:3100';

interface SentRequest {
  method: string;
  /** Path and query, without the server root. */
  url: string;
  headers: Record<string, string>;
  body?: unknown;
  signal?: AbortSignal;
}

type Reply = { status?: number; body?: unknown; headers?: Record<string, string> } | Error;

/**
 * A BookOrbit made of canned replies: `routes` maps "METHOD /path" (no /api/v1, no query) to the replies
 * for successive calls; the last one repeats. Every request is recorded in `sent`.
 */
function fakeServer(routes: Partial<Record<string, Reply | Reply[]>>): {
  fetch: FetchLike;
  sent: SentRequest[];
} {
  const sent: SentRequest[] = [];
  const calls = new Map<string, number>();
  const fetch: FetchLike = (input, init = {}) => {
    const url = new URL(input.toString());
    const method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    sent.push({
      method,
      url: `${url.pathname}${url.search}`,
      headers: init.headers as Record<string, string>,
      ...(body === undefined ? {} : { body }),
      ...(init.signal ? { signal: init.signal } : {}),
    });
    const key = `${method} ${url.pathname.replace(/^\/api\/v1/, '')}`;
    const replies = routes[key];
    if (replies === undefined)
      return Promise.resolve(new Response('{"message":"Not Found"}', { status: 404 }));
    const list = Array.isArray(replies) ? replies : [replies];
    const n = calls.get(key) ?? 0;
    calls.set(key, n + 1);
    const reply = list[Math.min(n, list.length - 1)];
    if (reply instanceof Error) return Promise.reject(reply);
    const text = reply.body === undefined ? null : JSON.stringify(reply.body);
    return Promise.resolve(new Response(text, { status: reply.status ?? 200, headers: reply.headers }));
  };
  return { fetch, sent };
}

function clientFor(
  routes: Record<string, Reply | Reply[]>,
  safety: SafetyOptions = { readOnly: false, dryRun: false },
): { client: BookOrbitClient; sent: SentRequest[] } {
  const server = fakeServer(routes);
  const client = new BookOrbitClient({
    baseUrl: `${BASE}/`,
    apiKey: 'bok_test_key',
    fetch: createSafeFetch(safety, server.fetch, () => undefined),
  });
  return { client, sent: server.sent };
}

// Trimmed copies of what BookOrbit v3.12.0 sends; extra fields are there to show they are ignored.
const ME = {
  id: 3,
  username: 'discordbot',
  name: 'Discord Bot',
  email: 'discordbot@bookorbit.test',
  active: true,
  isSuperuser: false,
  authenticationMethod: 'api_key',
  permissions: ['library_edit_metadata', 'manage_users'],
};
const LIBRARIES = [
  { id: 1, name: 'Public Domain', icon: 'BookOpen', folders: [] },
  { id: 2, name: 'Staff Only', icon: 'Lock', folders: [] },
];
const FRANKENSTEIN_DETAIL = {
  id: 7,
  libraryId: 1,
  libraryName: 'Public Domain',
  title: 'Frankenstein',
  subtitle: null,
  authors: [{ id: 4, name: 'Mary Wollstonecraft Shelley', sortName: 'Shelley, Mary' }],
};

function card(id: number, libraryId: number, title: string | null, authors: string[] = []): unknown {
  return { id, libraryId, title, authors, coverUrl: null };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('requests', () => {
  it('sends the API key as a bearer token to /api/v1, with a timeout', async () => {
    const { client, sent } = clientFor({ 'GET /auth/me': { body: ME } });
    await client.getMe();
    expect(sent).toEqual([
      {
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { authorization: 'Bearer bok_test_key', accept: 'application/json' },
        signal: expect.any(AbortSignal) as AbortSignal,
      },
    ]);
  });

  it('never shows the API key when the client is logged or serialized', () => {
    const { client } = clientFor({});
    expect(inspect(client, { depth: 5 })).not.toContain('bok_test_key');
    expect(JSON.stringify(client)).not.toContain('bok_test_key');
  });
});

describe('getMe', () => {
  it("maps the bot's account", async () => {
    const { client } = clientFor({ 'GET /auth/me': { body: ME } });
    expect(await client.getMe()).toStrictEqual({
      id: 3,
      username: 'discordbot',
      email: 'discordbot@bookorbit.test',
      isSuperuser: false,
      permissions: ['library_edit_metadata', 'manage_users'],
    });
  });

  it("drops a superuser's '*' permission and a missing email", async () => {
    const { client } = clientFor({
      'GET /auth/me': { body: { ...ME, email: null, isSuperuser: true, permissions: ['*'] } },
    });
    expect(await client.getMe()).toStrictEqual({
      id: 3,
      username: 'discordbot',
      isSuperuser: true,
      permissions: [],
    });
  });
});

describe('findUserByEmail', () => {
  const member = { ...ME, id: 2, username: 'member', email: 'member@bookorbit.test', permissions: [] };

  it('searches users and keeps only an exact email match', async () => {
    const lookalike = { ...member, id: 9, email: 'Member@bookorbit.test' };
    const { client, sent } = clientFor({ 'GET /users': { body: { users: [lookalike, member], total: 2 } } });
    expect(await client.findUserByEmail('member@bookorbit.test')).toMatchObject({ id: 2 });
    expect(sent[0]?.url).toBe('/api/v1/users?search=member%40bookorbit.test&page=0&pageSize=100');
  });

  it('pages on until it finds the user', async () => {
    const others = Array.from({ length: 100 }, (_, i) => ({ ...member, id: 100 + i, email: `x${i}@b.test` }));
    const { client, sent } = clientFor({
      'GET /users': [{ body: { users: others, total: 101 } }, { body: { users: [member], total: 101 } }],
    });
    expect(await client.findUserByEmail('member@bookorbit.test')).toMatchObject({ id: 2 });
    expect(sent.map((s) => new URL(s.url, BASE).searchParams.get('page'))).toEqual(['0', '1']);
  });

  it('falls back to an email that differs only in case, when just one user has it', async () => {
    const { client } = clientFor({ 'GET /users': { body: { users: [member], total: 1 } } });
    expect(await client.findUserByEmail('Member@BookOrbit.test')).toMatchObject({ id: 2 });
  });

  it('finds no one when several users differ from the email only in case', async () => {
    const twin = { ...member, id: 9, email: 'MEMBER@bookorbit.test' };
    const { client } = clientFor({ 'GET /users': { body: { users: [member, twin], total: 2 } } });
    expect(await client.findUserByEmail('Member@bookorbit.test')).toBeUndefined();
  });

  it('returns undefined when no user has that email', async () => {
    const { client, sent } = clientFor({ 'GET /users': { body: { users: [], total: 0 } } });
    expect(await client.findUserByEmail('nobody@bookorbit.test')).toBeUndefined();
    expect(sent).toHaveLength(1);
  });
});

describe('listLibraries', () => {
  it("joins the user's grants with library names, leaving out libraries the bot can't open", async () => {
    const grants = [
      { libraryId: 2, accessLevel: 'editor' },
      { libraryId: 5, accessLevel: 'viewer' },
    ];
    const { client } = clientFor({
      'GET /users/2': { body: { ...ME, id: 2 } },
      'GET /libraries': { body: LIBRARIES },
      'GET /users/2/library-access': { body: grants },
    });
    expect(await client.listLibraries(2)).toStrictEqual([
      { id: 2, name: 'Staff Only', accessLevel: 'editor' },
    ]);
  });

  it('gives a superuser every library the bot can open, as owner', async () => {
    const { client, sent } = clientFor({
      'GET /users/1': { body: { ...ME, id: 1, isSuperuser: true } },
      'GET /libraries': { body: LIBRARIES },
    });
    expect((await client.listLibraries(1)).map((l) => l.accessLevel)).toEqual(['owner', 'owner']);
    expect(sent.map((s) => s.url)).not.toContain('/api/v1/users/1/library-access');
  });

  it('throws BookOrbitNotFoundError for an unknown user', async () => {
    const { client } = clientFor({ 'GET /libraries': { body: LIBRARIES } });
    await expect(client.listLibraries(99)).rejects.toThrow(new BookOrbitNotFoundError('user', 99));
  });
});

describe('searchBooks', () => {
  const empty = { body: { items: [], total: 0 } };

  it('searches one library through its own endpoint, by id', async () => {
    const { client, sent } = clientFor({
      'GET /libraries': { body: LIBRARIES },
      'POST /libraries/1/books': {
        body: { items: [card(7, 1, 'Frankenstein', ['Mary Shelley']), card(8, 1, null)], total: 2, page: 0 },
      },
    });
    expect(await client.searchBooks('  frank  ', { libraryIds: [1] })).toStrictEqual([
      { id: 7, libraryId: 1, title: 'Frankenstein', authors: ['Mary Shelley'] },
      { id: 8, libraryId: 1, title: '', authors: [] },
    ]);
    expect(sent[1]).toMatchObject({
      method: 'POST',
      url: '/api/v1/libraries/1/books',
      body: {
        q: 'frank',
        sort: [{ field: 'title', dir: 'asc' }],
        pagination: { page: 0, size: SEARCH_PAGE_SIZE },
      },
    });
    expect(sent[1]?.body).not.toHaveProperty('filter');
  });

  it('takes the library id from the URL when a card has none', async () => {
    const { client } = clientFor({
      'GET /libraries': { body: LIBRARIES },
      'POST /libraries/2/books': { body: { items: [{ id: 9, title: 'X', authors: [] }], total: 1 } },
    });
    expect(await client.searchBooks('x', { libraryIds: [2] })).toEqual([
      { id: 9, libraryId: 2, title: 'X', authors: [] },
    ]);
  });

  it("leaves out one library the bot can't open, after reading the list again once", async () => {
    const { client, sent } = clientFor({ 'GET /libraries': { body: LIBRARIES } });
    expect(await client.searchBooks('x', { libraryIds: [42] })).toEqual([]);
    expect(sent.map((r) => r.url)).toEqual(['/api/v1/libraries', '/api/v1/libraries']);
  });

  it('finds one library added since the list was cached', async () => {
    const added = [...LIBRARIES, { id: 3, name: 'New Shelf' }];
    const { client } = clientFor({
      'GET /libraries': [{ body: LIBRARIES }, { body: added }],
      'POST /libraries/1/books': empty,
      'POST /libraries/3/books': { body: { items: [card(9, 3, 'A')], total: 1 } },
    });
    await client.searchBooks('a', { libraryIds: [1] });
    expect((await client.searchBooks('a', { libraryIds: [3] })).map((b) => b.id)).toEqual([9]);
  });

  it('searches several libraries at once and keeps only the wanted ones, by id', async () => {
    const { client, sent } = clientFor({
      'POST /books/query': {
        body: {
          items: [card(7, 1, 'A'), card(8, 2, 'B'), card(9, 3, 'C'), { id: 10, title: 'D', authors: [] }],
          total: 4,
        },
      },
    });
    expect((await client.searchBooks('x', { libraryIds: [1, 2] })).map((b) => b.id)).toEqual([7, 8]);
    expect(sent).toMatchObject([
      {
        method: 'POST',
        url: '/api/v1/books/query',
        body: { q: 'x', pagination: { page: 0, size: BROAD_SEARCH_PAGE_SIZE } },
      },
    ]);
    expect(sent[0]?.body).not.toHaveProperty('filter');
  });

  it('reads further pages until it has a full page of matches', async () => {
    const others = Array.from({ length: BROAD_SEARCH_PAGE_SIZE }, (_, i) => card(1000 + i, 3, `Other ${i}`));
    const mine = Array.from({ length: SEARCH_PAGE_SIZE + 10 }, (_, i) => card(i + 1, 1, `Mine ${i}`));
    const { client, sent } = clientFor({
      'POST /books/query': [{ body: { items: others, total: 999 } }, { body: { items: mine, total: 999 } }],
    });
    const found = await client.searchBooks('', { libraryIds: [1, 2] });
    expect(found).toHaveLength(SEARCH_PAGE_SIZE);
    expect(sent.map((r) => (r.body as { pagination: { page: number } }).pagination.page)).toEqual([0, 1]);
  });

  it('stops when the results run out, or after MAX_BROAD_SEARCH_PAGES', async () => {
    const others = Array.from({ length: BROAD_SEARCH_PAGE_SIZE }, (_, i) => card(1000 + i, 3, `Other ${i}`));
    const short = clientFor({ 'POST /books/query': { body: { items: [card(1, 1, 'A')], total: 1 } } });
    expect(await short.client.searchBooks('', { libraryIds: [1, 2] })).toHaveLength(1);
    expect(short.sent).toHaveLength(1);

    const endless = clientFor({ 'POST /books/query': { body: { items: others, total: 1_000_000 } } });
    expect(await endless.client.searchBooks('', { libraryIds: [1, 2] })).toEqual([]);
    expect(endless.sent).toHaveLength(MAX_BROAD_SEARCH_PAGES);
  });

  it('returns at most one page when searching several libraries', async () => {
    const items = Array.from({ length: 80 }, (_, i) => card(i + 1, 1, `Book ${i}`));
    const { client } = clientFor({ 'POST /books/query': { body: { items, total: 80 } } });
    expect(await client.searchBooks('', { libraryIds: [1, 2] })).toHaveLength(SEARCH_PAGE_SIZE);
  });

  it('sends no search text for a blank query', async () => {
    const { client, sent } = clientFor({ 'POST /books/query': empty });
    await client.searchBooks('   ', { libraryIds: [1, 2] });
    expect(sent[0]?.body).not.toHaveProperty('q');
  });

  it('asks nothing when no library is given', async () => {
    const { client, sent } = clientFor({});
    expect(await client.searchBooks('x', { libraryIds: [] })).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('still searches in read-only mode, because the query POSTs change nothing', async () => {
    const { client } = clientFor(
      { 'GET /libraries': { body: LIBRARIES }, 'POST /libraries/1/books': empty, 'POST /books/query': empty },
      { readOnly: true, dryRun: false },
    );
    await expect(client.searchBooks('x', { libraryIds: [1] })).resolves.toEqual([]);
    await expect(client.searchBooks('x', { libraryIds: [1, 2] })).resolves.toEqual([]);
  });
});

describe('countBooks', () => {
  it("reads the total of a one-book page, which counts every library the bot's account can open", async () => {
    const { client, sent } = clientFor({ 'POST /books/query': { body: { items: [], total: 1284 } } });
    expect(await client.countBooks()).toBe(1284);
    expect(sent[0].body).toMatchObject({ pagination: { page: 0, size: 1 } });
  });

  it('fails loudly when the answer has no total', async () => {
    const { client } = clientFor({ 'POST /books/query': { body: { items: [] } } });
    await expect(client.countBooks()).rejects.toThrow(BookOrbitResponseError);
  });
});

describe('listRecentBooks', () => {
  const card = (id: number, addedAt: string): Record<string, unknown> => ({
    id,
    libraryId: 1,
    title: `Book ${id}`,
    authors: ['A'],
    addedAt,
  });

  it("reads BookOrbit's recently-added row, newest first, cut to the limit", async () => {
    const { client, sent } = clientFor({
      'GET /dashboard/scrollers/recently-added': {
        body: {
          books: [
            card(1, '2026-12-01T00:00:00.000Z'),
            card(2, '2026-12-03T00:00:00.000Z'),
            card(3, '2026-12-02T00:00:00.000Z'),
          ],
          total: 3,
        },
      },
    });
    expect(await client.listRecentBooks(2)).toStrictEqual([
      { id: 2, libraryId: 1, title: 'Book 2', authors: ['A'], addedAt: '2026-12-03T00:00:00.000Z' },
      { id: 3, libraryId: 1, title: 'Book 3', authors: ['A'], addedAt: '2026-12-02T00:00:00.000Z' },
    ]);
    expect(sent[0].url).toBe('/api/v1/dashboard/scrollers/recently-added?limit=2');
  });

  it('gives an empty list when BookOrbit has no books, and fails loudly on a changed shape', async () => {
    const empty = clientFor({ 'GET /dashboard/scrollers/recently-added': { body: { books: [], total: 0 } } });
    expect(await empty.client.listRecentBooks(1)).toEqual([]);
    const changed = clientFor({
      'GET /dashboard/scrollers/recently-added': { body: { books: [{ id: 1 }] } },
    });
    await expect(changed.client.listRecentBooks(1)).rejects.toThrow(BookOrbitResponseError);
  });
});

describe('getBook', () => {
  it('maps the book detail', async () => {
    const { client } = clientFor({ 'GET /books/7': { body: FRANKENSTEIN_DETAIL } });
    expect(await client.getBook(7)).toStrictEqual({
      id: 7,
      libraryId: 1,
      title: 'Frankenstein',
      authors: ['Mary Wollstonecraft Shelley'],
    });
  });

  it('throws BookOrbitNotFoundError for an unknown book', async () => {
    const { client } = clientFor({});
    await expect(client.getBook(99)).rejects.toThrow(new BookOrbitNotFoundError('book', 99));
  });
});

describe('updateBook', () => {
  it('patches only the given fields, then reads the book back', async () => {
    const { client, sent } = clientFor({
      'PATCH /books/7/metadata': { body: { id: 7 } },
      'GET /books/7': { body: { ...FRANKENSTEIN_DETAIL, title: 'Frankenstein (1818)' } },
    });
    const book = await client.updateBook(7, { title: 'Frankenstein (1818)', authors: undefined });
    expect(book.title).toBe('Frankenstein (1818)');
    expect(sent[0]).toMatchObject({ method: 'PATCH', body: { title: 'Frankenstein (1818)' } });
    expect(sent[0]?.body).not.toHaveProperty('authors');
    expect(sent[0]?.headers['content-type']).toBe('application/json');
  });

  it('in dry-run sends nothing and shows the book as it would be', async () => {
    const { client, sent } = clientFor(
      { 'GET /books/7': { body: FRANKENSTEIN_DETAIL } },
      { readOnly: false, dryRun: true },
    );
    const book = await client.updateBook(7, { authors: ['M. Shelley'] });
    expect(book).toMatchObject({ title: 'Frankenstein', authors: ['M. Shelley'] });
    expect(sent.map((s) => s.method)).toEqual(['GET']);
  });

  it('is refused in read-only mode', async () => {
    const { client, sent } = clientFor({}, { readOnly: true, dryRun: false });
    await expect(client.updateBook(7, { title: 'x' })).rejects.toThrow(ReadOnlyModeError);
    expect(sent).toEqual([]);
  });

  it('throws BookOrbitNotFoundError for an unknown book', async () => {
    const { client } = clientFor({});
    await expect(client.updateBook(99, { title: 'x' })).rejects.toThrow(BookOrbitNotFoundError);
  });
});

describe('deleteBook', () => {
  it('deletes the one book by id', async () => {
    const { client, sent } = clientFor({ 'DELETE /books': { status: 204 } });
    await client.deleteBook(7);
    expect(sent).toMatchObject([{ method: 'DELETE', url: '/api/v1/books', body: { bookIds: [7] } }]);
  });

  it('in dry-run sends nothing but still refuses an unknown book', async () => {
    const { client, sent } = clientFor(
      { 'GET /books/7': { body: FRANKENSTEIN_DETAIL } },
      { readOnly: false, dryRun: true },
    );
    await client.deleteBook(7);
    await expect(client.deleteBook(99)).rejects.toThrow(new BookOrbitNotFoundError('book', 99));
    expect(sent.map((r) => r.method)).toEqual(['GET', 'GET']);
  });

  it('throws BookOrbitNotFoundError for an unknown book', async () => {
    const { client } = clientFor({
      'DELETE /books': { status: 404, body: { message: 'One or more books were not found' } },
    });
    await expect(client.deleteBook(99)).rejects.toThrow(new BookOrbitNotFoundError('book', 99));
  });
});

describe('book requests (#69)', () => {
  it('are not implemented yet', async () => {
    const { client } = clientFor({});
    await expect(client.createBookRequest(2, { title: 'x' })).rejects.toThrow(/#69/);
    await expect(client.listBookRequests()).rejects.toThrow(/#69/);
    await expect(client.cancelBookRequest(1)).rejects.toThrow(/#69/);
  });
});

describe('errors', () => {
  it("throws BookOrbitHttpError with BookOrbit's error code", async () => {
    const { client } = clientFor({
      'GET /auth/me': {
        status: 403,
        body: { statusCode: 403, message: 'This API key is read-only', errorCode: 'API_KEY_READ_ONLY' },
      },
    });
    const err = await client.getMe().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BookOrbitHttpError);
    expect(err).toMatchObject({
      status: 403,
      method: 'GET',
      path: '/auth/me',
      errorCode: 'API_KEY_READ_ONLY',
    });
  });

  it('throws BookOrbitHttpError for a 404 that is not a lookup, and for a non-JSON error page', async () => {
    const { client } = clientFor({ 'GET /users': { status: 502, body: undefined } });
    await expect(client.getMe()).rejects.toMatchObject({ status: 404, errorCode: undefined });
    await expect(client.findUserByEmail('a@b.test')).rejects.toMatchObject({ status: 502 });
  });

  it('throws BookOrbitResponseError when the answer has an unexpected shape', async () => {
    const { client } = clientFor({ 'GET /auth/me': { body: { id: 'three' } } });
    await expect(client.getMe()).rejects.toThrow(BookOrbitResponseError);
  });

  it('passes on network errors and timeouts', async () => {
    const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    const { client } = clientFor({
      'GET /auth/me': new TypeError('fetch failed'),
      'GET /books/1': timeout,
    });
    await expect(client.getMe()).rejects.toThrow('fetch failed');
    await expect(client.getBook(1)).rejects.toMatchObject({ name: 'TimeoutError' });
  });
});

describe('caching', () => {
  const member = {
    'GET /users/2': { body: { ...ME, id: 2 } },
    'GET /libraries': { body: LIBRARIES },
    'GET /users/2/library-access': { body: [{ libraryId: 1, accessLevel: 'viewer' }] },
    'GET /auth/me': { body: ME },
    'POST /libraries/1/books': { body: { items: [card(7, 1, 'Frankenstein')], total: 1 } },
    'GET /books/7': { body: FRANKENSTEIN_DETAIL },
  };
  const count = (sent: SentRequest[], url: string): number => sent.filter((s) => s.url === url).length;

  it("reuses the bot's account and library list for LIBRARY_CACHE_MS", async () => {
    vi.useFakeTimers();
    const { client, sent } = clientFor(member);
    await client.getMe();
    await client.searchBooks('a', { libraryIds: [1] });
    await client.searchBooks('b', { libraryIds: [1] });
    await client.getMe();
    expect(count(sent, '/api/v1/auth/me')).toBe(1);
    expect(count(sent, '/api/v1/libraries')).toBe(1);
    expect(count(sent, '/api/v1/libraries/1/books')).toBe(2);

    vi.advanceTimersByTime(LIBRARY_CACHE_MS);
    await client.getMe();
    await client.searchBooks('c', { libraryIds: [1] });
    expect(count(sent, '/api/v1/auth/me')).toBe(2);
    expect(count(sent, '/api/v1/libraries')).toBe(2);
  });

  it("reuses a member's libraries for MEMBER_LIBRARY_CACHE_MS", async () => {
    vi.useFakeTimers();
    const { client, sent } = clientFor(member);
    await client.listLibraries(2);
    await client.listLibraries(2);
    expect(count(sent, '/api/v1/users/2/library-access')).toBe(1);
    vi.advanceTimersByTime(MEMBER_LIBRARY_CACHE_MS);
    await client.listLibraries(2);
    expect(count(sent, '/api/v1/users/2/library-access')).toBe(2);
  });

  it('never caches books', async () => {
    const { client, sent } = clientFor(member);
    await client.getBook(7);
    await client.getBook(7);
    expect(count(sent, '/api/v1/books/7')).toBe(2);
  });

  it('does not cache failures', async () => {
    const { client, sent } = clientFor({ 'GET /auth/me': [{ status: 500 }, { body: ME }] });
    await expect(client.getMe()).rejects.toMatchObject({ status: 500 });
    await expect(client.getMe()).resolves.toMatchObject({ id: 3 });
    expect(sent).toHaveLength(2);
  });

  it('hands out copies, so changing a result never changes the cache', async () => {
    const { client } = clientFor(member);
    (await client.getMe()).permissions.push('changed');
    const libraries = await client.listLibraries(2);
    libraries.pop();
    expect(await client.listLibraries(2)).toHaveLength(1);
    expect((await client.getMe()).permissions).not.toContain('changed');
  });

  it('clearCache forgets everything', async () => {
    const { client, sent } = clientFor(member);
    await client.listLibraries(2);
    await client.getMe();
    client.clearCache();
    await client.listLibraries(2);
    await client.getMe();
    expect(count(sent, '/api/v1/libraries')).toBe(2);
    expect(count(sent, '/api/v1/auth/me')).toBe(2);
    expect(count(sent, '/api/v1/users/2/library-access')).toBe(2);
  });
});

describe('rate limits', () => {
  it('waits for Retry-After and tries again', async () => {
    vi.useFakeTimers();
    const { client, sent } = clientFor({
      'GET /auth/me': [{ status: 429, headers: { 'retry-after': '2' } }, { body: ME }],
    });
    const me = client.getMe();
    await vi.advanceTimersByTimeAsync(1999);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(me).resolves.toMatchObject({ id: 3 });
    expect(sent).toHaveLength(2);
  });

  it('gives up with a 429 BookOrbitHttpError after two retries', async () => {
    vi.useFakeTimers();
    const { client, sent } = clientFor({ 'GET /auth/me': { status: 429 } });
    const me = client.getMe().catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    expect(await me).toMatchObject({ name: 'BookOrbitHttpError', status: 429 });
    expect(sent).toHaveLength(3);
  });

  it('reads Retry-After as seconds or a date, within limits', () => {
    const now = Date.parse('2026-12-18T20:00:00Z');
    expect(retryAfterMs('3', now)).toBe(3000);
    expect(retryAfterMs('Fri, 18 Dec 2026 20:00:05 GMT', now)).toBe(5000);
    expect(retryAfterMs('3600', now)).toBe(MAX_RETRY_WAIT_MS);
    expect(retryAfterMs('-5', now)).toBe(0);
    expect(retryAfterMs(null, now)).toBe(1000);
    expect(retryAfterMs('soon', now)).toBe(1000);
  });
});

describe('listBooks', () => {
  const page = {
    items: [
      {
        id: 6,
        libraryId: 1,
        title: 'Moby Dick',
        authors: ['Herman Melville'],
        publishedYear: 1851,
        files: [{ format: 'epub' }, { format: 'epub' }, { format: null }],
        hasCover: true,
      },
    ],
    total: 11,
  };
  const sort = [{ field: 'addedAt', dir: 'desc' }];

  it('asks for one page, newest added first, and maps the card', async () => {
    const { client, sent } = clientFor({ 'POST /books/query': { body: page } });
    const result = await client.listBooks({ query: ' melville ', page: 2, pageSize: 5 });

    expect(sent[0].body).toEqual({ q: 'melville', sort, pagination: { page: 2, size: 5 } });
    expect(result).toEqual({
      total: 11,
      books: [
        {
          id: 6,
          libraryId: 1,
          title: 'Moby Dick',
          authors: ['Herman Melville'],
          year: 1851,
          formats: ['epub'],
          hasCover: true,
        },
      ],
    });
  });

  it('asks by rule for an ISBN and for recent books', async () => {
    const { client, sent } = clientFor({ 'POST /books/query': { body: page } });
    await client.listBooks({ query: '978-0142437247', addedWithinDays: 30, page: 0, pageSize: 5 });

    expect(sent[0].body).toEqual({
      filter: {
        type: 'group',
        join: 'AND',
        rules: [
          { type: 'rule', field: 'isbn', operator: 'eq', value: '9780142437247' },
          { type: 'rule', field: 'addedAt', operator: 'withinLast', value: 30 },
        ],
      },
      sort,
      pagination: { page: 0, size: 5 },
    });
  });

  it('searches the digits as text when no book has that ISBN', async () => {
    const { client, sent } = clientFor({ 'POST /books/query': { body: { items: [], total: 0 } } });
    await client.listBooks({ query: '1234567890', page: 0, pageSize: 5 });

    expect(sent).toHaveLength(2);
    expect(sent[1].body).toEqual({ q: '1234567890', sort, pagination: { page: 0, size: 5 } });
  });

  it("gives an empty page for a library the bot can't open", async () => {
    const { client, sent } = clientFor({ 'GET /libraries': { body: [{ id: 1, name: 'Fiction' }] } });
    expect(await client.listBooks({ libraryId: 9, page: 0, pageSize: 5 })).toEqual({ books: [], total: 0 });
    expect(sent.every((r) => r.method === 'GET')).toBe(true);
  });
});

describe('getThumbnail', () => {
  it('gives undefined for no cover and throws for other refusals', async () => {
    const { client } = clientFor({ 'GET /books/2/thumbnail': { status: 500 } });
    expect(await client.getThumbnail(1)).toBeUndefined();
    await expect(client.getThumbnail(2)).rejects.toThrow(BookOrbitHttpError);
  });
});
