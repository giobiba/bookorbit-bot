import { expect, it } from 'vitest';

import type { Book, SearchOptions } from '../../bookorbit/api.js';
import { FakeBookOrbit } from '../fake-bookorbit.js';
import { SAMPLE } from '../sample-data.js';
import { MAX_SWEEP_ROUNDS, sweepLeftovers, taggedTitle } from './leftovers.js';

it('removes only what integration tests left behind', async () => {
  const bookOrbit = new FakeBookOrbit();
  const leftover = { libraryId: SAMPLE.staffLibraryId, title: taggedTitle('upload'), authors: [] };
  bookOrbit.books.push({ id: 100, ...leftover });
  await bookOrbit.createBookRequest(SAMPLE.memberId, { title: taggedTitle('request') });
  const booksBefore = bookOrbit.books.length;

  expect(await sweepLeftovers(bookOrbit)).toBe(2);
  expect(bookOrbit.books).toHaveLength(booksBefore - 1);
  expect(bookOrbit.books.map((b) => b.id)).not.toContain(100);
  expect(bookOrbit.requests.map((r) => r.status)).toEqual(['pending', 'cancelled']);
  expect(await sweepLeftovers(bookOrbit)).toBe(0);
});

/** A BookOrbit whose search returns at most `pageSize` results, like a paginated API. */
class PagedFakeBookOrbit extends FakeBookOrbit {
  constructor(private readonly pageSize: number) {
    super();
  }

  override async searchBooks(query: string, options: SearchOptions): Promise<Book[]> {
    return (await super.searchBooks(query, options)).slice(0, this.pageSize);
  }
}

it('keeps searching until every tagged book is gone when search returns one page at a time', async () => {
  const bookOrbit = new PagedFakeBookOrbit(2);
  for (let i = 0; i < 5; i++) {
    bookOrbit.books.push({
      id: 100 + i,
      libraryId: SAMPLE.staffLibraryId,
      title: taggedTitle(`b${i}`),
      authors: [],
    });
  }

  expect(await sweepLeftovers(bookOrbit)).toBe(5);
  expect(bookOrbit.books.filter((b) => b.id >= 100)).toEqual([]);
});

it('gives up instead of looping forever when tagged books keep coming back', async () => {
  const bookOrbit = new FakeBookOrbit();
  const stuck = { id: 100, libraryId: SAMPLE.staffLibraryId, title: taggedTitle('stuck'), authors: [] };
  bookOrbit.books.push(stuck);
  bookOrbit.deleteBook = (): Promise<void> => Promise.resolve(); // the delete "succeeds" but nothing changes

  await expect(sweepLeftovers(bookOrbit)).rejects.toThrow(`after ${MAX_SWEEP_ROUNDS} rounds`);
});
