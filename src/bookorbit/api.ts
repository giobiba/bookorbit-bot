// What the bot needs from BookOrbit. BookOrbitClient (./client.ts) talks to a real server;
// FakeBookOrbit (src/testing/fake-bookorbit.ts) keeps the same data in memory for tests, so feature
// code takes a BookOrbitApi and never knows which one it has.
//
// The shapes are the bot's own view of the data. BookOrbitClient maps BookOrbit v3.12.0's responses onto
// them, and its integration tests check the mapping against the dev server; extend them as features need.

export interface Library {
  id: number;
  name: string;
}

/** What a user may do in one library. Editing or deleting its books needs editor or owner. */
export const ACCESS_LEVELS = ['viewer', 'editor', 'owner'] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];

/** A library one user can open, with their access level there. */
export interface UserLibrary extends Library {
  accessLevel: AccessLevel;
}

export interface SearchOptions {
  /**
   * Libraries to search in, by id. Ids the bot's account cannot open are left out. One id uses BookOrbit's
   * per-library search; several search everything the bot can open and keep these.
   */
  libraryIds: number[];
}

export interface Book {
  id: number;
  libraryId: number;
  title: string;
  authors: string[];
}

/** One page of the library list. */
export interface ListBooksOptions {
  /** One library by id; every library the bot can open when left out. */
  libraryId?: number;
  /** Text to match in titles and authors, or an ISBN. */
  query?: string;
  /** Only books added in this many days. */
  addedWithinDays?: number;
  /** Counted from 0. */
  page: number;
  pageSize: number;
}

export interface ListedBook extends Book {
  year?: number;
  /** File formats, such as `epub`. */
  formats: string[];
  hasCover: boolean;
}

export interface BookPage {
  books: ListedBook[];
  /** How many books match, over all pages. */
  total: number;
}

/** A book from BookOrbit's recently-added row. */
export interface RecentBook extends Book {
  /** When BookOrbit added it, as an ISO 8601 timestamp. */
  addedAt: string;
}

/** Fields an edit may change; anything left out stays as it is. */
export interface BookUpdate {
  title?: string;
  authors?: string[];
}

export const BOOK_REQUEST_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;
export type BookRequestStatus = (typeof BOOK_REQUEST_STATUSES)[number];

export interface BookRequest {
  id: number;
  /** The BookOrbit user the request was filed for. */
  userId: number;
  title: string;
  author?: string;
  status: BookRequestStatus;
}

export interface NewBookRequest {
  title: string;
  author?: string;
}

export interface User {
  id: number;
  username: string;
  /** BookOrbit accounts may have no email. */
  email?: string;
  /** A superuser may do everything and open every library, whatever `permissions` lists. */
  isSuperuser: boolean;
  /** BookOrbit permission names, such as `library_edit_metadata` or `library_delete_books`. */
  permissions: string[];
}

export interface BookOrbitApi {
  /** The account the bot's API key belongs to. Its `permissions` are the ones the key was created with. */
  getMe(): Promise<User>;
  findUserByEmail(email: string): Promise<User | undefined>;
  /**
   * Libraries the given BookOrbit user can open, with their access level. Libraries the bot's own account
   * cannot open are left out. Throws BookOrbitNotFoundError if there is no such user.
   */
  listLibraries(userId: number): Promise<UserLibrary[]>;
  /** Books whose title or author matches `query`, from the given libraries only. At most one page. */
  searchBooks(query: string, options: SearchOptions): Promise<Book[]>;
  /** Matching books, newest added first. A library the bot can't open gives an empty page. */
  listBooks(options: ListBooksOptions): Promise<BookPage>;
  /** The book's small cover image (JPEG), or undefined when it has none. */
  getThumbnail(bookId: number): Promise<Uint8Array | undefined>;
  /** How many books are in all the libraries the bot's account can open. */
  countBooks(): Promise<number>;
  /**
   * The newest `limit` books, newest first, from BookOrbit's own recently-added row (no time window), in
   * the libraries the bot's account can open.
   */
  listRecentBooks(limit: number): Promise<RecentBook[]>;
  /** Throws BookOrbitNotFoundError if there is no such book. */
  getBook(bookId: number): Promise<Book>;
  /** Throws BookOrbitNotFoundError if there is no such book. */
  updateBook(bookId: number, update: BookUpdate): Promise<Book>;
  /** Throws BookOrbitNotFoundError if there is no such book. */
  deleteBook(bookId: number): Promise<void>;
  /** Files a request on behalf of `userId` (needs manage_book_requests, see #1). */
  createBookRequest(userId: number, request: NewBookRequest): Promise<BookRequest>;
  listBookRequests(): Promise<BookRequest[]>;
  cancelBookRequest(requestId: number): Promise<void>;
}

export class BookOrbitNotFoundError extends Error {
  constructor(
    readonly kind: 'book' | 'book request' | 'library' | 'user',
    readonly id: number,
  ) {
    super(`BookOrbit has no ${kind} ${id}`);
    this.name = 'BookOrbitNotFoundError';
  }
}
