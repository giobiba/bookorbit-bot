// Integration tests mark everything they create with INTEGRATION_TAG and delete it afterwards.
// If a run crashes first, the sweep at the start of the next run removes what it left behind.
import type { BookOrbitApi } from '../../bookorbit/api.js';

export const INTEGRATION_TAG = 'integration-test';

/** A title for something a test creates, so the sweep can find it later. */
export function taggedTitle(name: string): string {
  return `[${INTEGRATION_TAG}] ${name}`;
}

export function isTagged(title: string): boolean {
  return title.startsWith(`[${INTEGRATION_TAG}]`);
}

/** Most search rounds per library before the sweep gives up, so a search that never empties can't loop. */
export const MAX_SWEEP_ROUNDS = 50;

/** Deletes tagged books and cancels pending tagged requests. Returns how many it cleaned up. */
export async function sweepLeftovers(api: BookOrbitApi): Promise<number> {
  let cleaned = 0;
  const me = await api.getMe();
  for (const library of await api.listLibraries(me.id)) {
    // Search again after each batch of deletes until no tagged book is left, so the sweep also works
    // if BookOrbit returns search results a page at a time. #16 checks against the dev server that
    // searching for INTEGRATION_TAG finds tagged titles at all.
    for (let round = 1; ; round++) {
      const tagged = (await api.searchBooks(library.id, INTEGRATION_TAG)).filter((b) => isTagged(b.title));
      if (tagged.length === 0) break;
      if (round > MAX_SWEEP_ROUNDS) {
        throw new Error(
          `Leftover sweep still finds tagged books in library ${library.id} after ${MAX_SWEEP_ROUNDS} rounds`,
        );
      }
      for (const book of tagged) {
        await api.deleteBook(book.id);
        cleaned++;
      }
    }
  }
  for (const request of await api.listBookRequests()) {
    if (request.status !== 'pending' || !isTagged(request.title)) continue;
    await api.cancelBookRequest(request.id);
    cleaned++;
  }
  return cleaned;
}
