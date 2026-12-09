// BookOrbit API client (#16). Every HTTP call must go through createSafeFetch (./safety.ts).
import { notImplementedAsync } from '../shared/not-implemented.js';
import type { FetchLike } from './safety.js';

export interface BookOrbitClientOptions {
  /** Server root, such as http://localhost:3100. */
  baseUrl: string;
  apiKey: string;
  /** A fetch wrapped by createSafeFetch. */
  fetch: FetchLike;
}

export class BookOrbitClient {
  constructor(readonly options: BookOrbitClientOptions) {}

  /** Libraries the given BookOrbit user can open. */
  listLibraries(_userId: number): Promise<unknown[]> {
    return notImplementedAsync('BookOrbitClient.listLibraries (#16)');
  }

  searchBooks(_libraryId: number, _query: string): Promise<unknown[]> {
    return notImplementedAsync('BookOrbitClient.searchBooks (#16)');
  }

  getBook(_bookId: number): Promise<unknown> {
    return notImplementedAsync('BookOrbitClient.getBook (#16)');
  }
}
