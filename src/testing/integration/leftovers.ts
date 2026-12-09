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

/** Deletes tagged books and cancels pending tagged requests. Returns how many it cleaned up. */
export async function sweepLeftovers(api: BookOrbitApi): Promise<number> {
  let cleaned = 0;
  const me = await api.getMe();
  for (const library of await api.listLibraries(me.id)) {
    for (const book of await api.searchBooks(library.id, INTEGRATION_TAG)) {
      if (!isTagged(book.title)) continue;
      await api.deleteBook(book.id);
      cleaned++;
    }
  }
  for (const request of await api.listBookRequests()) {
    if (request.status !== 'pending' || !isTagged(request.title)) continue;
    await api.cancelBookRequest(request.id);
    cleaned++;
  }
  return cleaned;
}
