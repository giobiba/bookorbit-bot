// BookOrbit API client (#16). Every HTTP call must go through createSafeFetch (./safety.ts).
import { notImplementedAsync } from '../shared/not-implemented.js';
import type { Book, BookOrbitApi, BookRequest, BookUpdate, Library, NewBookRequest, User } from './api.js';
import type { SafeFetch } from './safety.js';

export interface BookOrbitClientOptions {
  /** Server root, such as http://localhost:3100. */
  baseUrl: string;
  apiKey: string;
  /** Made by createSafeFetch; plain fetch is refused so the read-only and dry-run guards always apply. */
  fetch: SafeFetch;
}

export class BookOrbitClient implements BookOrbitApi {
  // Private, so logging or inspecting the client never prints the API key.
  // eslint-disable-next-line no-unused-private-class-members -- the request methods read it once #16 lands.
  readonly #options: BookOrbitClientOptions;

  constructor(options: BookOrbitClientOptions) {
    this.#options = options;
  }

  getMe(): Promise<User> {
    return notImplementedAsync('BookOrbitClient.getMe (#16)');
  }

  findUserByEmail(_email: string): Promise<User | undefined> {
    return notImplementedAsync('BookOrbitClient.findUserByEmail (#16)');
  }

  listLibraries(_userId: number): Promise<Library[]> {
    return notImplementedAsync('BookOrbitClient.listLibraries (#16)');
  }

  searchBooks(_libraryId: number, _query: string): Promise<Book[]> {
    return notImplementedAsync('BookOrbitClient.searchBooks (#16)');
  }

  getBook(_bookId: number): Promise<Book> {
    return notImplementedAsync('BookOrbitClient.getBook (#16)');
  }

  updateBook(_bookId: number, _update: BookUpdate): Promise<Book> {
    return notImplementedAsync('BookOrbitClient.updateBook (#16)');
  }

  deleteBook(_bookId: number): Promise<void> {
    return notImplementedAsync('BookOrbitClient.deleteBook (#16)');
  }

  createBookRequest(_userId: number, _request: NewBookRequest): Promise<BookRequest> {
    return notImplementedAsync('BookOrbitClient.createBookRequest (#16)');
  }

  listBookRequests(): Promise<BookRequest[]> {
    return notImplementedAsync('BookOrbitClient.listBookRequests (#16)');
  }

  cancelBookRequest(_requestId: number): Promise<void> {
    return notImplementedAsync('BookOrbitClient.cancelBookRequest (#16)');
  }
}
