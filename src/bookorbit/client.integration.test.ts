// BookOrbitClient against the dev BookOrbit (CONTRIBUTING.md, "Integration tests"): checks that each
// method's request and mapping match BookOrbit v3.12.0, and that FakeBookOrbit's assumptions hold.
// Book request methods are tested with #69.
import { afterEach, beforeAll, describe, expect, inject, it } from 'vitest';

import { INTEGRATION_TAG, isTagged, taggedTitle } from '../testing/integration/leftovers.js';
import type { Book, UserLibrary } from './api.js';
import { ACCESS_LEVELS, BookOrbitNotFoundError } from './api.js';
import { BookOrbitClient } from './client.js';
import { createSafeFetch } from './safety.js';

const { url, apiKey, botUsername } = inject('devBookOrbit');
// Writes are on: this is the throwaway server, and the tests need them.
const safeFetch = createSafeFetch({ readOnly: false, dryRun: false });
const client = new BookOrbitClient({ baseUrl: url, apiKey, fetch: safeFetch });

/** An id no record will have. */
const MISSING_ID = 2_000_000_000;

let botId: number;
let libraries: UserLibrary[];
let libraryIds: number[];

beforeAll(async () => {
  botId = (await client.getMe()).id;
  libraries = await client.listLibraries(botId);
  libraryIds = libraries.map((l) => l.id);
});

describe('accounts and libraries', () => {
  it("getMe gives the seed's bot account with the permissions the bot needs", async () => {
    const me = await client.getMe();
    expect(me).toMatchObject({ username: botUsername, isSuperuser: false });
    expect(me.permissions).toEqual(
      expect.arrayContaining(['manage_users', 'library_edit_metadata', 'library_delete_books']),
    );
  });

  it('findUserByEmail finds a user by email, ignoring case', async () => {
    // The seed gives every account <username>@bookorbit.test.
    const email = `${botUsername}@bookorbit.test`;
    expect(await client.findUserByEmail(email)).toMatchObject({ id: botId, email });
    expect(await client.findUserByEmail(email.toUpperCase())).toMatchObject({ id: botId, email });
    expect(await client.findUserByEmail('nobody@bookorbit.test')).toBeUndefined();
  });

  it("listLibraries gives the bot's libraries with an access level", () => {
    expect(libraries.map((l) => l.name)).toContain('Public Domain');
    for (const library of libraries) expect(ACCESS_LEVELS).toContain(library.accessLevel);
  });

  it('listLibraries throws BookOrbitNotFoundError for an unknown user', async () => {
    await expect(client.listLibraries(MISSING_ID)).rejects.toThrow(BookOrbitNotFoundError);
  });
});

describe('reading books', () => {
  it('searchBooks finds seeded books by title and by author', async () => {
    const byTitle = await client.searchBooks('frankenstein', { libraryIds });
    expect(byTitle.map((b) => b.title)).toEqual(
      expect.arrayContaining([expect.stringMatching(/Frankenstein/)]),
    );
    const byAuthor = await client.searchBooks('Melville', { libraryIds });
    expect(byAuthor.map((b) => b.title)).toEqual(expect.arrayContaining([expect.stringMatching(/Moby/)]));
    for (const book of [...byTitle, ...byAuthor]) expect(libraryIds).toContain(book.libraryId);
  });

  it('searchBooks across several libraries keeps only the given ones', async () => {
    // With the seed's one library, an extra unknown id is what makes this a several-library search.
    const found = await client.searchBooks('frankenstein', { libraryIds: [...libraryIds, MISSING_ID] });
    expect(found.map((b) => b.title)).toEqual(
      expect.arrayContaining([expect.stringMatching(/Frankenstein/)]),
    );
    for (const book of found) expect(libraryIds).toContain(book.libraryId);
    const none = await client.searchBooks('frankenstein', { libraryIds: [MISSING_ID, MISSING_ID + 1] });
    expect(none).toEqual([]);
  });

  it('searchBooks finds nothing outside the given libraries', async () => {
    expect(await client.searchBooks('frankenstein', { libraryIds: [MISSING_ID] })).toEqual([]);
  });

  it('getBook gives the same book search found', async () => {
    const found = (await client.searchBooks('frankenstein', { libraryIds })).at(0);
    if (!found) throw new Error('search found no Frankenstein to compare with');
    expect(await client.getBook(found.id)).toStrictEqual(found);
  });

  it('getBook throws BookOrbitNotFoundError for an unknown book', async () => {
    await expect(client.getBook(MISSING_ID)).rejects.toThrow(BookOrbitNotFoundError);
  });
});

describe('counting and recent books', () => {
  it('countBooks counts the seeded books', async () => {
    expect(await client.countBooks()).toBeGreaterThanOrEqual(6);
  });

  it('listRecentBooks gives the newest books first, cut to the limit', async () => {
    const recent = await client.listRecentBooks(3);
    expect(recent).toHaveLength(3);
    const times = recent.map((b) => Date.parse(b.addedAt));
    expect(times.every((t) => !Number.isNaN(t))).toBe(true);
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(await client.listRecentBooks(1)).toHaveLength(1);
  });
});

describe('changing books', () => {
  const created: number[] = [];

  afterEach(async () => {
    // Try every delete before failing, so one refusal doesn't leave the other books behind.
    const failures: unknown[] = [];
    for (const id of created.splice(0)) {
      await client.deleteBook(id).catch((err: unknown) => {
        if (!(err instanceof BookOrbitNotFoundError)) failures.push(err);
      });
    }
    if (failures.length > 0) throw new AggregateError(failures, 'Could not delete the books this test made');
  });

  /** Uploads a tiny FictionBook with a tagged title and waits until BookOrbit has read its metadata. */
  async function uploadTaggedBook(name: string): Promise<Book> {
    const title = taggedTitle(name);
    const fb2 =
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info>' +
      `<author><first-name>Test</first-name><last-name>Writer</last-name></author><book-title>${title}</book-title>` +
      '<lang>en</lang></title-info></description><body><section><p>Test.</p></section></body></FictionBook>';
    const form = new FormData();
    form.append(
      'file',
      new Blob([fb2], { type: 'application/xml' }),
      `${INTEGRATION_TAG}-${name}-${Date.now()}.fb2`,
    );
    const libraryId = libraries.find((l) => l.name === 'Public Domain')?.id;
    if (libraryId === undefined) throw new Error('The dev seed has no Public Domain library');
    const response = await safeFetch(`${url}/api/v1/libraries/${libraryId}/upload`, {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}` },
      body: form,
    });
    expect(response.status).toBe(201);
    const { bookId } = (await response.json()) as { bookId: number };
    created.push(bookId);

    // Metadata is read in the background; wait for it, so it can't overwrite a test's edit later.
    const deadline = Date.now() + 20_000;
    for (;;) {
      const book = await client.getBook(bookId);
      // Title and author arrive separately; wait for both.
      if (book.title === title && book.authors.length > 0) return book;
      if (Date.now() > deadline) throw new Error(`BookOrbit did not read the metadata of book ${bookId}`);
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }

  it('searchBooks finds tagged books by the tag, as the leftover sweep needs', async () => {
    const book = await uploadTaggedBook('search');
    const found = await client.searchBooks(INTEGRATION_TAG, { libraryIds });
    expect(found.filter((b) => isTagged(b.title)).map((b) => b.id)).toContain(book.id);
  });

  it('updateBook changes the title and authors and returns the new book', async () => {
    const book = await uploadTaggedBook('update');
    const title = taggedTitle('updated');
    const updated = await client.updateBook(book.id, { title, authors: ['Ada Example', 'Bo Example'] });
    expect(updated).toStrictEqual({ ...book, title, authors: ['Ada Example', 'Bo Example'] });
    expect(await client.getBook(book.id)).toStrictEqual(updated);
  });

  it('updateBook leaves out fields that are not given', async () => {
    const book = await uploadTaggedBook('partial');
    const updated = await client.updateBook(book.id, { title: taggedTitle('partial 2') });
    expect(updated.authors).toEqual(book.authors);
  });

  it('updateBook throws BookOrbitNotFoundError for an unknown book', async () => {
    await expect(client.updateBook(MISSING_ID, { title: taggedTitle('x') })).rejects.toThrow(
      BookOrbitNotFoundError,
    );
  });

  it('deleteBook removes the book, and a second delete is BookOrbitNotFoundError', async () => {
    const book = await uploadTaggedBook('delete');
    await client.deleteBook(book.id);
    await expect(client.getBook(book.id)).rejects.toThrow(BookOrbitNotFoundError);
    await expect(client.deleteBook(book.id)).rejects.toThrow(BookOrbitNotFoundError);
  });
});

describe('the library list', () => {
  it('listBooks pages every book, newest added first, with the card fields', async () => {
    const all = await client.listBooks({ page: 0, pageSize: 200 });
    expect(all.total).toBeGreaterThanOrEqual(all.books.length);
    const [first, second] = [
      await client.listBooks({ page: 0, pageSize: 2 }),
      await client.listBooks({ page: 1, pageSize: 2 }),
    ];
    expect([...first.books, ...second.books]).toEqual(all.books.slice(0, 4));
    expect(all.books.some((b) => b.formats.includes('epub') && b.year !== undefined)).toBe(true);
  });

  it('listBooks searches, within one library too, and by ISBN and date added', async () => {
    const [libraryId] = libraryIds;
    const found = await client.listBooks({ libraryId, query: 'Melville', page: 0, pageSize: 5 });
    expect(found.books.map((b) => b.title)).toEqual([expect.stringMatching(/Moby/)]);
    expect(await client.listBooks({ libraryId: MISSING_ID, page: 0, pageSize: 5 })).toEqual({
      books: [],
      total: 0,
    });
    // An ISBN no seeded book has: BookOrbit must accept the rule and match nothing.
    expect((await client.listBooks({ query: '9999999999999', page: 0, pageSize: 5 })).total).toBe(0);
    const everything = await client.listBooks({ addedWithinDays: 36_500, page: 0, pageSize: 1 });
    expect(everything.total).toBeGreaterThan(0);
    expect((await client.listBooks({ libraryId, addedWithinDays: 0, page: 0, pageSize: 1 })).total).toBe(0);
  });

  it('getThumbnail gives an image for a book with a cover, and undefined for a missing book', async () => {
    const { books } = await client.listBooks({ page: 0, pageSize: 50 });
    const covered = books.find((b) => b.hasCover);
    expect(covered).toBeDefined();
    const image = await client.getThumbnail(covered?.id ?? 0);
    expect(Array.from(image?.slice(0, 2) ?? [])).toEqual([0xff, 0xd8]);
    expect(await client.getThumbnail(MISSING_ID)).toBeUndefined();
  });
});
