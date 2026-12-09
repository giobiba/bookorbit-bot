// What the bot needs from BookOrbit. BookOrbitClient (./client.ts) talks to a real server;
// FakeBookOrbit (src/testing/fake-bookorbit.ts) keeps the same data in memory for tests, so feature
// code takes a BookOrbitApi and never knows which one it has.
//
// The shapes are the bot's own view of the data. #16 maps BookOrbit v3.12.0's responses onto them and
// checks the mapping against the dev server in integration tests; extend them there as features need.

export interface Library {
  id: number;
  name: string;
}

export interface Book {
  id: number;
  libraryId: number;
  title: string;
  authors: string[];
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
  email: string;
  isAdmin: boolean;
}

export interface BookOrbitApi {
  /** The account the bot's API key belongs to. */
  getMe(): Promise<User>;
  findUserByEmail(email: string): Promise<User | undefined>;
  /** Libraries the given BookOrbit user can open. */
  listLibraries(userId: number): Promise<Library[]>;
  searchBooks(libraryId: number, query: string): Promise<Book[]>;
  /** Throws BookOrbitNotFoundError if there is no such book. */
  getBook(bookId: number): Promise<Book>;
  updateBook(bookId: number, update: BookUpdate): Promise<Book>;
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
