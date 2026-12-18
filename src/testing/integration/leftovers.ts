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

/**
 * Deletes tagged books in every library the bot can open. Returns how many it deleted.
 * Searches again after each batch until none is left, so it also works when search returns one page.
 */
export async function sweepLeftoverBooks(api: BookOrbitApi): Promise<number> {
  const me = await api.getMe();
  const libraryIds = (await api.listLibraries(me.id)).map((l) => l.id);
  let deleted = 0;
  for (let round = 1; ; round++) {
    const tagged = (await api.searchBooks(INTEGRATION_TAG, { libraryIds })).filter((b) => isTagged(b.title));
    if (tagged.length === 0) return deleted;
    if (round > MAX_SWEEP_ROUNDS) {
      throw new Error(`Leftover sweep still finds tagged books after ${MAX_SWEEP_ROUNDS} rounds`);
    }
    for (const book of tagged) {
      await api.deleteBook(book.id);
      deleted++;
    }
  }
}

/** Cancels pending tagged book requests. Returns how many it cancelled. */
export async function sweepLeftoverRequests(api: BookOrbitApi): Promise<number> {
  let cancelled = 0;
  for (const request of await api.listBookRequests()) {
    if (request.status !== 'pending' || !isTagged(request.title)) continue;
    await api.cancelBookRequest(request.id);
    cancelled++;
  }
  return cancelled;
}

/** Both sweeps. Returns how many leftovers it cleaned up. */
export async function sweepLeftovers(api: BookOrbitApi): Promise<number> {
  return (await sweepLeftoverBooks(api)) + (await sweepLeftoverRequests(api));
}
