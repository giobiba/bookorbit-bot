// Handles the library list (#4): its buttons, its dropdown and the search form. What it looks like is in
// ./list-view.ts.
//
// Loading a page takes longer than Discord's 3 seconds can be trusted for, so each click locks the message
// (../interactions/busy.ts) and edits it again when BookOrbit answers; a newer click on the same message wins (claims). Search terms
// are kept here, by message, for as long as the bot runs: after a restart a searched list has expired.
import {
  type ButtonInteraction,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from 'discord.js';

import type { BookOrbitApi, ListedBook } from '../bookorbit/api.js';
import { TtlCache } from '../bookorbit/ttl-cache.js';
import { loadInPlace } from '../interactions/busy.js';
import type { CustomId } from '../interactions/custom-id.js';
import { logger } from '../shared/logger.js';
import { UserFacingError } from '../shared/user-errors.js';
import { squareCover } from './cover.js';
import type { Icons } from './icons.js';
import {
  BOOKS_PER_PAGE,
  decodePlace,
  type ListMessage,
  listMessage,
  type ListPlace,
  listPlaceholder,
  pageCount,
  RECENT_DAYS,
  searchForm,
  TERM_INPUT,
} from './list-view.js';

/** Most messages whose search term is remembered; the oldest is forgotten first. */
export const MAX_REMEMBERED_TERMS = 1_000;
/** How long a padded cover is reused; a cover changed in BookOrbit shows up after this. */
export const COVER_CACHE_MS = 10 * 60_000;

type Click = ButtonInteraction | StringSelectMenuInteraction;
/** A submitted form that was opened from a message, so it can edit that message. */
type ModalMessageSubmit = ModalSubmitInteraction & {
  deferUpdate: Click['deferUpdate'];
  update: Click['update'];
};

/** Which interaction may still edit each panel message. */
export interface Claims {
  claim(message: string, interactionId: string): void;
  holds(message: string, interactionId: string): boolean;
  /** Forgets the claim: nothing still loading may edit the message. */
  release(message: string): void;
}

export interface BookList {
  /** Turns the message into the first page of a list. */
  open(interaction: Click, message: string, place: ListPlace): Promise<void>;
  /** A button or the dropdown with a "books:..." customId. */
  handle(interaction: Click, message: string, id: CustomId): Promise<void>;
  /** The search form. */
  submit(interaction: ModalSubmitInteraction, message: string, id: CustomId): Promise<void>;
}

export function createBookList(
  bookOrbit: BookOrbitApi,
  claims: Claims,
  libraryName: (id: number) => Promise<string | undefined>,
  icons: () => Icons,
): BookList {
  const terms = new Map<string, string>();
  // Padding a cover takes processor time that holds up everyone else, so each is done once in a while.
  const squared = new TtlCache<number, Buffer | undefined>(COVER_CACHE_MS);

  async function cover(bookId: number): Promise<Buffer | undefined> {
    const image = await bookOrbit.getThumbnail(bookId);
    return image === undefined ? undefined : squareCover(image);
  }

  function remember(message: string, term: string): void {
    terms.delete(message);
    terms.set(message, term);
    const oldest = terms.keys().next();
    if (terms.size > MAX_REMEMBERED_TERMS && oldest.done !== true) terms.delete(oldest.value);
  }

  function termFor(message: string, place: ListPlace): string | undefined {
    if (!place.searched) return undefined;
    const term = terms.get(message);
    if (term === undefined) throw new UserFacingError('EXPIRED');
    return term;
  }

  async function covers(books: ListedBook[]): Promise<Map<number, Uint8Array>> {
    const found = new Map<number, Uint8Array>();
    await Promise.all(
      books
        .filter((b) => b.hasCover)
        .map(async (b) => {
          try {
            const image = await squared.get(b.id, () => cover(b.id));
            if (image !== undefined) found.set(b.id, image);
          } catch (err) {
            // The list is still useful without a picture, also when it is not one we can read.
            logger.warn({ err, bookId: b.id }, 'could not load a cover');
          }
        }),
    );
    return found;
  }

  /** The list at `place`, or nothing when a newer click has taken over the message meanwhile. */
  async function load(
    interaction: Click | ModalMessageSubmit,
    message: string,
    place: ListPlace,
    term: string | undefined,
  ): Promise<ListMessage | undefined> {
    const fetchPage = (page: number): ReturnType<BookOrbitApi['listBooks']> =>
      bookOrbit.listBooks({
        ...(place.choice === 'all' ? {} : { libraryId: place.choice }),
        ...(term === undefined ? {} : { query: term }),
        ...(place.scope === 'recent' ? { addedWithinDays: RECENT_DAYS } : {}),
        page,
        pageSize: BOOKS_PER_PAGE,
      });
    let page = place.page;
    let result = await fetchPage(page);
    // Books were removed since the button was made: show the last page there is.
    if (result.books.length === 0 && result.total > 0) {
      page = pageCount(result.total) - 1;
      result = await fetchPage(page);
    }
    const images = await covers(result.books);
    const name = place.choice === 'all' ? undefined : await libraryName(place.choice);
    if (!claims.holds(message, interaction.id)) return undefined;
    return listMessage(
      { ...place, page },
      {
        ...result,
        covers: images,
        icons: icons(),
        ...(term === undefined ? {} : { term }),
        ...(name === undefined ? {} : { libraryName: name }),
      },
    );
  }

  async function show(
    interaction: Click | ModalMessageSubmit,
    message: string,
    place: ListPlace,
  ): Promise<void> {
    const term = termFor(message, place);
    claims.claim(message, interaction.id);
    try {
      await loadInPlace(
        interaction,
        () => load(interaction, message, place, term),
        () => claims.holds(message, interaction.id),
      );
    } finally {
      if (claims.holds(message, interaction.id)) claims.release(message);
    }
  }

  return {
    open: show,

    async handle(interaction, message, id): Promise<void> {
      const place = decodePlace(id.args);
      if (place === undefined) throw new UserFacingError('EXPIRED');
      const isSelect = interaction.isStringSelectMenu();
      if (isSelect ? id.action !== 'pick' : id.action === 'pick') throw new UserFacingError('EXPIRED');
      switch (id.action) {
        case 'prev':
        case 'next':
        case 'clear':
        case 'back':
          await show(interaction, message, place);
          return;
        case 'search':
          if (interaction.isButton()) {
            await interaction.showModal(searchForm(place, place.searched ? terms.get(message) : undefined));
          }
          return;
        case 'filter':
        case 'pick':
          claims.release(message);
          await interaction.update(listPlaceholder(id.action === 'pick' ? 'Book' : 'Filter', place));
          return;
        default:
          throw new UserFacingError('EXPIRED');
      }
    },

    async submit(interaction, message, id): Promise<void> {
      const place = decodePlace(id.args);
      if (id.action !== 'query' || place === undefined || !interaction.isFromMessage()) {
        throw new UserFacingError('EXPIRED');
      }
      const term = interaction.fields.getTextInputValue(TERM_INPUT).trim();
      const previous = terms.get(message);
      if (term !== '') remember(message, term);
      try {
        await show(interaction, message, { ...place, page: 0, searched: term !== '' });
      } catch (err) {
        // The old list is back on screen, so its buttons must page through its own term again.
        if (previous === undefined) terms.delete(message);
        else remember(message, previous);
        throw err;
      }
    },
  };
}
