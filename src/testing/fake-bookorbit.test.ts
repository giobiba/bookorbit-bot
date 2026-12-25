import { describe, expect, it } from 'vitest';

import { BookOrbitNotFoundError } from '../bookorbit/api.js';
import { SEARCH_PAGE_SIZE } from '../bookorbit/client.js';
import { DEFAULT_ADDED_AT, FakeBookOrbit } from './fake-bookorbit.js';
import { SAMPLE } from './sample-data.js';

describe('FakeBookOrbit', () => {
  it('shows each user only the libraries their account can open, with their access level', async () => {
    const bookOrbit = new FakeBookOrbit();
    expect(await bookOrbit.listLibraries(SAMPLE.memberId)).toEqual([
      { id: SAMPLE.publicDomainLibraryId, name: 'Public Domain', accessLevel: 'viewer' },
    ]);
    await expect(bookOrbit.listLibraries(999)).rejects.toThrow(BookOrbitNotFoundError);
  });

  it('gives a superuser every library as owner', async () => {
    const libraries = await new FakeBookOrbit().listLibraries(SAMPLE.adminId);
    expect(libraries.map((l) => [l.id, l.accessLevel])).toEqual([
      [SAMPLE.publicDomainLibraryId, 'owner'],
      [SAMPLE.staffLibraryId, 'owner'],
    ]);
  });

  it('searches titles and authors in the given libraries only, ignoring case', async () => {
    const bookOrbit = new FakeBookOrbit();
    const publicDomain = { libraryIds: [SAMPLE.publicDomainLibraryId] };
    const byTitle = await bookOrbit.searchBooks('MOBY', publicDomain);
    const byAuthor = await bookOrbit.searchBooks('shelley', publicDomain);
    expect(byTitle.map((b) => b.id)).toEqual([SAMPLE.mobyDickId]);
    expect(byAuthor.map((b) => b.id)).toEqual([SAMPLE.frankensteinId]);
    expect(await bookOrbit.searchBooks('handbook', publicDomain)).toEqual([]);
  });

  it('sorts results by title and returns one page, like the client', async () => {
    const bookOrbit = new FakeBookOrbit();
    for (let i = 0; i < SEARCH_PAGE_SIZE + 5; i++) {
      bookOrbit.books.push({
        id: 100 + i,
        libraryId: SAMPLE.publicDomainLibraryId,
        title: `Zz ${i}`,
        authors: [],
      });
    }
    const found = await bookOrbit.searchBooks('', { libraryIds: [SAMPLE.publicDomainLibraryId] });
    expect(found).toHaveLength(SEARCH_PAGE_SIZE);
    expect(found[0]?.title).toBe("Alice's Adventures in Wonderland");
  });

  it("leaves out libraries the bot's account can't open, for searches and library lists", async () => {
    const bookOrbit = new FakeBookOrbit();
    const bot = bookOrbit.users.find((u) => u.id === SAMPLE.botId);
    if (!bot) throw new Error('no bot in the sample data');
    bot.libraryAccess = [{ libraryId: SAMPLE.publicDomainLibraryId, accessLevel: 'editor' }];
    expect(await bookOrbit.searchBooks('handbook', { libraryIds: [SAMPLE.staffLibraryId] })).toEqual([]);
    expect((await bookOrbit.listLibraries(SAMPLE.adminId)).map((l) => l.id)).toEqual([
      SAMPLE.publicDomainLibraryId,
    ]);
  });

  it('searches several libraries at once and leaves out unknown ones', async () => {
    const bookOrbit = new FakeBookOrbit();
    const both = { libraryIds: [SAMPLE.publicDomainLibraryId, SAMPLE.staffLibraryId, 999] };
    expect((await bookOrbit.searchBooks('', both)).map((b) => b.id)).toHaveLength(7);
    expect(await bookOrbit.searchBooks('', { libraryIds: [] })).toEqual([]);
  });

  it("counts the books in libraries the bot's account can open", async () => {
    const bookOrbit = new FakeBookOrbit();
    expect(await bookOrbit.countBooks()).toBe(7);
    bookOrbit.users.find((u) => u.id === SAMPLE.botId)?.libraryAccess.pop();
    expect(await bookOrbit.countBooks()).toBe(6);
  });

  it('lists the newest books first, later ids first when added at the same moment', async () => {
    const bookOrbit = new FakeBookOrbit();
    bookOrbit.addedAt.set(SAMPLE.frankensteinId, '2026-12-01T00:00:00.000Z');
    expect((await bookOrbit.listRecentBooks(2)).map((b) => [b.id, b.addedAt])).toEqual([
      [SAMPLE.frankensteinId, '2026-12-01T00:00:00.000Z'],
      [SAMPLE.staffHandbookId, DEFAULT_ADDED_AT],
    ]);
    expect(await bookOrbit.listRecentBooks(0)).toEqual([]);
    bookOrbit.users.find((u) => u.id === SAMPLE.botId)?.libraryAccess.pop();
    expect((await bookOrbit.listRecentBooks(10)).map((b) => b.id)).not.toContain(SAMPLE.staffHandbookId);
  });

  it('updates and deletes books in its own state', async () => {
    const bookOrbit = new FakeBookOrbit();
    await bookOrbit.updateBook(SAMPLE.frankensteinId, { title: 'Frankenstein (1818)' });
    expect((await bookOrbit.getBook(SAMPLE.frankensteinId)).title).toBe('Frankenstein (1818)');

    await bookOrbit.deleteBook(SAMPLE.frankensteinId);
    await expect(bookOrbit.getBook(SAMPLE.frankensteinId)).rejects.toThrow(BookOrbitNotFoundError);
    expect(bookOrbit.calls).toEqual([
      `updateBook ${SAMPLE.frankensteinId} {"title":"Frankenstein (1818)"}`,
      `getBook ${SAMPLE.frankensteinId}`,
      `deleteBook ${SAMPLE.frankensteinId}`,
      `getBook ${SAMPLE.frankensteinId}`,
    ]);
  });

  it('files and cancels requests for a user', async () => {
    const bookOrbit = new FakeBookOrbit();
    const request = await bookOrbit.createBookRequest(SAMPLE.memberId, {
      title: 'Ulysses',
      author: undefined,
    });
    expect(request).toStrictEqual({ id: 2, userId: SAMPLE.memberId, title: 'Ulysses', status: 'pending' });

    await bookOrbit.cancelBookRequest(request.id);
    expect(bookOrbit.requests.find((r) => r.id === request.id)?.status).toBe('cancelled');
    await expect(bookOrbit.cancelBookRequest(request.id)).rejects.toThrow(/only pending/);
  });

  it('ignores fields an update leaves undefined, like JSON over HTTP', async () => {
    const bookOrbit = new FakeBookOrbit();
    await bookOrbit.updateBook(SAMPLE.frankensteinId, { title: 'F', authors: undefined });
    expect(await bookOrbit.getBook(SAMPLE.frankensteinId)).toMatchObject({
      title: 'F',
      authors: ['Mary Wollstonecraft Shelley'],
    });
    expect(
      await bookOrbit.searchBooks('shelley', { libraryIds: [SAMPLE.publicDomainLibraryId] }),
    ).toHaveLength(1);
  });

  it('returns copies, so changing a result never changes its state', async () => {
    const bookOrbit = new FakeBookOrbit();
    const book = await bookOrbit.getBook(SAMPLE.frankensteinId);
    book.title = 'changed';
    expect((await bookOrbit.getBook(SAMPLE.frankensteinId)).title).toBe('Frankenstein');
  });

  it('starts every instance from fresh sample data', async () => {
    await new FakeBookOrbit().deleteBook(SAMPLE.frankensteinId);
    expect(await new FakeBookOrbit().getBook(SAMPLE.frankensteinId)).toMatchObject({ title: 'Frankenstein' });
  });

  it('fails the next call on request, once', async () => {
    const bookOrbit = new FakeBookOrbit();
    bookOrbit.failNext('deleteBook', new Error('BookOrbit is down'));
    await expect(bookOrbit.deleteBook(SAMPLE.frankensteinId)).rejects.toThrow('BookOrbit is down');
    await bookOrbit.deleteBook(SAMPLE.frankensteinId);
    expect(bookOrbit.books.map((b) => b.id)).not.toContain(SAMPLE.frankensteinId);
  });

  it('finds users by email and gives the bot account from getMe', async () => {
    const bookOrbit = new FakeBookOrbit();
    expect(await bookOrbit.findUserByEmail('member@bookorbit.test')).toMatchObject({ id: SAMPLE.memberId });
    expect(await bookOrbit.findUserByEmail('Member@BookOrbit.test')).toMatchObject({ id: SAMPLE.memberId });
    expect(await bookOrbit.findUserByEmail(' member@bookorbit.test ')).toBeUndefined();
    expect(await bookOrbit.findUserByEmail('nobody@bookorbit.test')).toBeUndefined();
    expect(await bookOrbit.getMe()).toEqual({
      id: SAMPLE.botId,
      username: 'discordbot',
      email: 'discordbot@bookorbit.test',
      isSuperuser: false,
      permissions: expect.arrayContaining(['manage_users', 'library_delete_books']) as string[],
    });
    expect(await bookOrbit.getMe()).not.toHaveProperty('libraryAccess');
  });
});
