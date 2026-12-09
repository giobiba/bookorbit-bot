// BookOrbit API client (#16). Every HTTP call must go through createSafeFetch (./safety.ts).
import { notImplemented } from '../shared/notImplemented.js';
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
  async listLibraries(_userId: number): Promise<unknown[]> {
    notImplemented('BookOrbitClient.listLibraries (#16)');
  }

  async searchBooks(_libraryId: number, _query: string): Promise<unknown[]> {
    notImplemented('BookOrbitClient.searchBooks (#16)');
  }

  async getBook(_bookId: number): Promise<unknown> {
    notImplemented('BookOrbitClient.getBook (#16)');
  }
}
