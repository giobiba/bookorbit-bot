import { expect, it } from 'vitest';

import { FakeBookOrbit } from '../fake-bookorbit.js';
import { SAMPLE } from '../sample-data.js';
import { sweepLeftovers, taggedTitle } from './leftovers.js';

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
