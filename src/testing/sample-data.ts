// Sample BookOrbit data for tests, shaped like the dev BookOrbit's seed (dev/README.md):
// the six public-domain ebooks, plus a second library that only admins can open.
import type { Book, BookRequest, Library } from '../bookorbit/api.js';
import type { FakeBookOrbitData, FakeUser } from './fake-bookorbit.js';

/** Ids of the sample records, so tests can name them instead of repeating numbers. */
export const SAMPLE = {
  publicDomainLibraryId: 1,
  staffLibraryId: 2,
  adminId: 1,
  memberId: 2,
  botId: 3,
  frankensteinId: 1,
  mobyDickId: 6,
  staffHandbookId: 7,
  pendingRequestId: 1,
} as const;

/** A fresh copy of the sample data on every call, so one test's changes never leak into another. */
export function sampleData(): FakeBookOrbitData {
  const libraries: Library[] = [
    { id: SAMPLE.publicDomainLibraryId, name: 'Public Domain' },
    { id: SAMPLE.staffLibraryId, name: 'Staff Only' },
  ];
  const publicDomain = SAMPLE.publicDomainLibraryId;
  const books: Book[] = [
    { id: 1, libraryId: publicDomain, title: 'Frankenstein', authors: ['Mary Wollstonecraft Shelley'] },
    { id: 2, libraryId: publicDomain, title: "Alice's Adventures in Wonderland", authors: ['Lewis Carroll'] },
    {
      id: 3,
      libraryId: publicDomain,
      title: 'The Adventures of Sherlock Holmes',
      authors: ['Arthur Conan Doyle'],
    },
    { id: 4, libraryId: publicDomain, title: 'The Time Machine', authors: ['H. G. Wells'] },
    { id: 5, libraryId: publicDomain, title: 'The Picture of Dorian Gray', authors: ['Oscar Wilde'] },
    { id: 6, libraryId: publicDomain, title: 'Moby Dick; Or, The Whale', authors: ['Herman Melville'] },
    { id: 7, libraryId: SAMPLE.staffLibraryId, title: 'Staff Handbook', authors: ['The Admins'] },
  ];
  const users: FakeUser[] = [
    {
      id: SAMPLE.adminId,
      username: 'admin',
      email: 'admin@bookorbit.test',
      isAdmin: true,
      libraryIds: [SAMPLE.publicDomainLibraryId, SAMPLE.staffLibraryId],
    },
    {
      id: SAMPLE.memberId,
      username: 'member',
      email: 'member@bookorbit.test',
      isAdmin: false,
      libraryIds: [SAMPLE.publicDomainLibraryId],
    },
    {
      id: SAMPLE.botId,
      username: 'discordbot',
      email: 'discordbot@bookorbit.test',
      isAdmin: false,
      libraryIds: [SAMPLE.publicDomainLibraryId, SAMPLE.staffLibraryId],
    },
  ];
  const requests: BookRequest[] = [
    {
      id: SAMPLE.pendingRequestId,
      userId: SAMPLE.memberId,
      title: 'Dracula',
      author: 'Bram Stoker',
      status: 'pending',
    },
  ];
  return { libraries, books, users, requests, botUserId: SAMPLE.botId };
}
