// An in-memory BookOrbit for tests: same interface as BookOrbitClient, no server. It is deliberately no
// more lenient than the real API is assumed to be (#16 checks these against the dev server): emails
// match exactly, and only pending requests can be cancelled. Its state is public,
// so a test can set it up and check it directly:
//
//   const bookOrbit = new FakeBookOrbit();            // starts with sampleData()
//   await removeBook(bookOrbit, SAMPLE.frankensteinId);
//   expect(bookOrbit.books.map((b) => b.id)).not.toContain(SAMPLE.frankensteinId);
import type {
  Book,
  BookOrbitApi,
  BookRequest,
  BookUpdate,
  Library,
  NewBookRequest,
  User,
} from '../bookorbit/api.js';
import { BookOrbitNotFoundError } from '../bookorbit/api.js';
import { sampleData } from './sample-data.js';

/** A user plus the libraries their account can open. */
export interface FakeUser extends User {
  libraryIds: number[];
}

export interface FakeBookOrbitData {
  libraries: Library[];
  books: Book[];
  users: FakeUser[];
  requests: BookRequest[];
  /** The user getMe() returns: the account the bot's API key belongs to. */
  botUserId: number;
}

type Method = keyof BookOrbitApi;

export class FakeBookOrbit implements BookOrbitApi {
  readonly libraries: Library[];
  readonly books: Book[];
  readonly users: FakeUser[];
  readonly requests: BookRequest[];
  botUserId: number;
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
      const user = this.users.find((u) => u.email === email);
      return user && toUser(user);
    });
  }

  listLibraries(userId: number): Promise<Library[]> {
    return this.#run('listLibraries', [userId], () => {
      const { libraryIds } = this.#user(userId);
      return this.libraries.filter((l) => libraryIds.includes(l.id));
    });
  }

  searchBooks(libraryId: number, query: string): Promise<Book[]> {
    return this.#run('searchBooks', [libraryId, query], () => {
      this.#library(libraryId);
      const q = query.trim().toLowerCase();
      return this.books.filter(
        (b) =>
          b.libraryId === libraryId &&
          (b.title.toLowerCase().includes(q) || b.authors.some((a) => a.toLowerCase().includes(q))),
      );
    });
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

  #library(id: number): Library {
    const library = this.libraries.find((l) => l.id === id);
    if (!library) throw new BookOrbitNotFoundError('library', id);
    return library;
  }

  #book(id: number): Book {
    const book = this.books.find((b) => b.id === id);
    if (!book) throw new BookOrbitNotFoundError('book', id);
    return book;
  }
}

function toUser({ id, username, email, isAdmin }: FakeUser): User {
  return { id, username, email, isAdmin };
}

function nextId(items: { id: number }[]): number {
  return Math.max(0, ...items.map((i) => i.id)) + 1;
}
