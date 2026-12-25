// An in-memory BookOrbit for tests: same interface as BookOrbitClient, no server. It is deliberately no
// more lenient than the real API (BookOrbitClient's integration tests check it against the dev server):
// email lookup, search (libraries asked for, sorted by title, one page) and library lists follow the
// client's rules, and only pending requests can be cancelled (#69 checks that last one). Its state is public,
// so a test can set it up and check it directly:
//
//   const bookOrbit = new FakeBookOrbit();            // starts with sampleData()
//   await removeBook(bookOrbit, SAMPLE.frankensteinId);
//   expect(bookOrbit.books.map((b) => b.id)).not.toContain(SAMPLE.frankensteinId);
import type {
  AccessLevel,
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
} from '../bookorbit/api.js';
import { BookOrbitNotFoundError } from '../bookorbit/api.js';
import { asIsbn, MAX_QUERY_LENGTH, SEARCH_PAGE_SIZE } from '../bookorbit/client.js';
import { sampleData } from './sample-data.js';

/** A user plus the libraries their account can open. A superuser opens every library as owner. */
export interface FakeUser extends User {
  libraryAccess: { libraryId: number; accessLevel: AccessLevel }[];
}

export interface FakeBookOrbitData {
  libraries: Library[];
  books: Book[];
  users: FakeUser[];
  requests: BookRequest[];
  /** The user getMe() returns: the account the bot's API key belongs to. */
  botUserId: number;
}

/** When a book counts as added if `addedAt` has no entry for it. */
export const DEFAULT_ADDED_AT = '2026-01-01T00:00:00.000Z';

type Method = keyof BookOrbitApi;

export class FakeBookOrbit implements BookOrbitApi {
  readonly libraries: Library[];
  readonly books: Book[];
  readonly users: FakeUser[];
  readonly requests: BookRequest[];
  botUserId: number;
  /** When each book was added, by book id, as an ISO timestamp. Books without an entry use DEFAULT_ADDED_AT. */
  readonly addedAt = new Map<number, string>();
  /** What a listed book has beyond Book, by id. Books without an entry are EPUBs with no year or cover. */
  readonly details = new Map<number, { year?: number; formats?: string[]; isbn?: string }>();
  /** Cover images by book id. */
  readonly thumbnails = new Map<number, Uint8Array>();
  /** Every call in order, such as `deleteBook 3`, for tests that check what was (not) sent. */
  readonly calls: string[] = [];
  readonly #failures = new Map<Method, Error>();

  constructor(data: FakeBookOrbitData = sampleData()) {
    const copy = structuredClone(data);
    this.libraries = copy.libraries;
    this.books = copy.books;
    this.users = copy.users;
    this.requests = copy.requests;
    this.botUserId = copy.botUserId;
  }

  /** Makes the next call to `method` reject with `error`, to test how features handle failures. */
  failNext(method: Method, error: Error): void {
    this.#failures.set(method, error);
  }

  getMe(): Promise<User> {
    return this.#run('getMe', [], () => toUser(this.#user(this.botUserId)));
  }

  findUserByEmail(email: string): Promise<User | undefined> {
    return this.#run('findUserByEmail', [email], () => {
      // Like the client: an exact match, else the only one that differs just in case.
      const exact = this.users.find((u) => u.email === email);
      const ignoringCase = this.users.filter((u) => u.email?.toLowerCase() === email.toLowerCase());
      const user = exact ?? (ignoringCase.length === 1 ? ignoringCase[0] : undefined);
      return user && toUser(user);
    });
  }

  listLibraries(userId: number): Promise<UserLibrary[]> {
    return this.#run('listLibraries', [userId], () => {
      const user = this.#user(userId);
      // Like the client: only libraries the bot's own account can open.
      const visible = this.#botLibraries();
      if (user.isSuperuser) return visible.map((l) => ({ ...l, accessLevel: 'owner' as const }));
      return user.libraryAccess.flatMap(({ libraryId, accessLevel }) => {
        const library = visible.find((l) => l.id === libraryId);
        return library ? [{ ...library, accessLevel }] : [];
      });
    });
  }

  searchBooks(query: string, options: SearchOptions): Promise<Book[]> {
    return this.#run('searchBooks', [query, options], () => {
      // Like the client: libraries the bot can't open are left out, the text is cut at
      // MAX_QUERY_LENGTH, and one page of SEARCH_PAGE_SIZE comes back, sorted by title.
      const visible = new Set(this.#botLibraries().map((l) => l.id));
      const q = query.trim().slice(0, MAX_QUERY_LENGTH).toLowerCase();
      return this.books
        .filter(
          (b) =>
            options.libraryIds.includes(b.libraryId) &&
            visible.has(b.libraryId) &&
            (b.title.toLowerCase().includes(q) || b.authors.some((a) => a.toLowerCase().includes(q))),
        )
        .sort((a, b) => a.title.localeCompare(b.title))
        .slice(0, SEARCH_PAGE_SIZE);
    });
  }

  listBooks(options: ListBooksOptions): Promise<BookPage> {
    return this.#run('listBooks', [options], () => {
      const query = (options.query ?? '').trim().slice(0, MAX_QUERY_LENGTH);
      const isbn = asIsbn(query);
      const q = query.toLowerCase();
      const since =
        options.addedWithinDays === undefined ? -Infinity : Date.now() - options.addedWithinDays * 86_400_000;
      const addedAt = (b: Book): number => Date.parse(this.addedAt.get(b.id) ?? DEFAULT_ADDED_AT);
      const found = this.#visibleBooks()
        .filter(
          (b) =>
            (options.libraryId === undefined || b.libraryId === options.libraryId) &&
            addedAt(b) >= since &&
            (isbn === undefined
              ? b.title.toLowerCase().includes(q) || b.authors.some((a) => a.toLowerCase().includes(q))
              : this.details.get(b.id)?.isbn === isbn),
        )
        .sort((a, b) => {
          const newer = addedAt(b) - addedAt(a);
          return newer === 0 ? b.id - a.id : newer;
        });
      const start = options.page * options.pageSize;
      return {
        total: found.length,
        books: found.slice(start, start + options.pageSize).map((b) => {
          const { year, formats = ['epub'] } = this.details.get(b.id) ?? {};
          return {
            ...b,
            ...(year === undefined ? {} : { year }),
            formats,
            hasCover: this.thumbnails.has(b.id),
          };
        }),
      };
    });
  }

  getThumbnail(bookId: number): Promise<Uint8Array | undefined> {
    return this.#run('getThumbnail', [bookId], () => this.thumbnails.get(bookId));
  }

  countBooks(): Promise<number> {
    return this.#run('countBooks', [], () => this.#visibleBooks().length);
  }

  listRecentBooks(limit: number): Promise<RecentBook[]> {
    return this.#run('listRecentBooks', [limit], () =>
      this.#visibleBooks()
        .map((b) => ({ ...b, addedAt: this.addedAt.get(b.id) ?? DEFAULT_ADDED_AT }))
        // Newest first; books added at the same moment: the later id first, like a newer row.
        .sort((a, b) => {
          const newer = Date.parse(b.addedAt) - Date.parse(a.addedAt);
          return newer === 0 ? b.id - a.id : newer;
        })
        .slice(0, limit),
    );
  }

  getBook(bookId: number): Promise<Book> {
    return this.#run('getBook', [bookId], () => this.#book(bookId));
  }

  updateBook(bookId: number, update: BookUpdate): Promise<Book> {
    return this.#run('updateBook', [bookId, update], () => {
      const book = this.#book(bookId);
      // Like JSON over HTTP: fields left undefined are not sent, and unknown fields are ignored.
      if (update.title !== undefined) book.title = update.title;
      if (update.authors !== undefined) book.authors = [...update.authors];
      return book;
    });
  }

  deleteBook(bookId: number): Promise<void> {
    return this.#run('deleteBook', [bookId], () => {
      this.books.splice(this.books.indexOf(this.#book(bookId)), 1);
    });
  }

  createBookRequest(userId: number, request: NewBookRequest): Promise<BookRequest> {
    return this.#run('createBookRequest', [userId, request], () => {
      this.#user(userId);
      // Only known fields, and no undefined ones, like JSON over HTTP.
      const created: BookRequest = {
        id: nextId(this.requests),
        userId,
        title: request.title,
        ...(request.author === undefined ? {} : { author: request.author }),
        status: 'pending',
      };
      this.requests.push(created);
      return created;
    });
  }

  listBookRequests(): Promise<BookRequest[]> {
    return this.#run('listBookRequests', [], () => this.requests);
  }

  cancelBookRequest(requestId: number): Promise<void> {
    return this.#run('cancelBookRequest', [requestId], () => {
      const request = this.requests.find((r) => r.id === requestId);
      if (!request) throw new BookOrbitNotFoundError('book request', requestId);
      if (request.status !== 'pending') {
        throw new Error(
          `Book request ${requestId} is ${request.status}; only pending requests can be cancelled`,
        );
      }
      request.status = 'cancelled';
    });
  }

  /** Records the call, applies a queued failure, and hands back a copy so callers can't edit our state. */
  async #run<T>(method: Method, args: unknown[], body: () => T): Promise<T> {
    this.calls.push([method, ...args.map((a) => JSON.stringify(a))].join(' '));
    // Let the caller's code run on as it would while waiting for a real server.
    await Promise.resolve();
    const failure = this.#failures.get(method);
    if (failure) {
      this.#failures.delete(method);
      throw failure;
    }
    return structuredClone(body());
  }

  #user(id: number): FakeUser {
    const user = this.users.find((u) => u.id === id);
    if (!user) throw new BookOrbitNotFoundError('user', id);
    return user;
  }

  #botLibraries(): Library[] {
    const bot = this.#user(this.botUserId);
    if (bot.isSuperuser) return this.libraries;
    return this.libraries.filter((l) => bot.libraryAccess.some((a) => a.libraryId === l.id));
  }

  /** Books in libraries the bot's own account can open. */
  #visibleBooks(): Book[] {
    const visible = new Set(this.#botLibraries().map((l) => l.id));
    return this.books.filter((b) => visible.has(b.libraryId));
  }

  #book(id: number): Book {
    const book = this.books.find((b) => b.id === id);
    if (!book) throw new BookOrbitNotFoundError('book', id);
    return book;
  }
}

function toUser({ libraryAccess: _libraryAccess, ...user }: FakeUser): User {
  return user;
}

function nextId(items: { id: number }[]): number {
  return Math.max(0, ...items.map((i) => i.id)) + 1;
}
