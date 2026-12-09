// BookOrbit API client (#16). Every HTTP call must go through createSafeFetch (./safety.ts).
import { notImplementedAsync } from '../shared/not-implemented.js';
import type { SafeFetch } from './safety.js';

export interface BookOrbitClientOptions {
  /** Server root, such as http://localhost:3100. */
  baseUrl: string;
  apiKey: string;
  /** Made by createSafeFetch; plain fetch is refused so the read-only and dry-run guards always apply. */
  fetch: SafeFetch;
}

export class BookOrbitClient {
  // Private, so logging or inspecting the client never prints the API key.
  // eslint-disable-next-line no-unused-private-class-members -- the request methods read it once #16 lands.
  readonly #options: BookOrbitClientOptions;

  constructor(options: BookOrbitClientOptions) {
    this.#options = options;
  }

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
