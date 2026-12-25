// The library list the panel's Search and Recently added buttons open (#4; mockup:
// docs/mockups/03-browse.png). Pure: a state in, a Discord message or form out. Handling is in ./list.ts.
//
// The buttons carry which list they belong to in their customIds: "books:<action>:<scope>:<library>:<page>:<s>",
// where <s> is "s" while a search term applies. The term itself can be too long for a customId, so
// ./list.ts keeps it.
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  SectionBuilder,
  SeparatorBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
  ThumbnailBuilder,
} from 'discord.js';

import type { ListedBook } from '../bookorbit/api.js';
import { encodeCustomId } from '../interactions/custom-id.js';
import type { Icons } from './icons.js';
import {
  COLOR,
  decodeChoice,
  encodeChoice,
  escapeText,
  type LibraryChoice,
  type PanelMessage,
} from './panel-view.js';

export const BOOKS_PER_PAGE = 5;
/** How far back "Recently added" goes. */
export const RECENT_DAYS = 30;
// Longest texts shown, in characters. Longer ones make Discord draw the list wider than usual, or push
// Filter onto a second row.
const BUTTON_TERM_LENGTH = 20;
const HEADING_TERM_LENGTH = 30;
const TITLE_LENGTH = 45;
const AUTHORS_LENGTH = 32;
export const MAX_TERM_LENGTH = 100;
/** The search form's one text input. */
export const TERM_INPUT = 'term';

const SCOPES = ['all', 'recent'] as const;
export type ListScope = (typeof SCOPES)[number];

/** Which list, and which page of it. */
export interface ListPlace {
  scope: ListScope;
  choice: LibraryChoice;
  /** Counted from 0. */
  page: number;
  searched: boolean;
}

export interface ListContent {
  books: ListedBook[];
  total: number;
  /** Cover images by book id, for the books that have one. */
  covers: ReadonlyMap<number, Uint8Array>;
  /** The search term, when place.searched. */
  term?: string;
  libraryName?: string;
  /** The bot's own button icons; text is used where one is missing. */
  icons?: Icons;
}

export interface ListMessage extends PanelMessage {
  /** Always empty, so an edit drops the covers of the page before. */
  attachments: [];
  files: { attachment: Buffer; name: string }[];
}

export function encodePlace({ scope, choice, page, searched }: ListPlace): string[] {
  return [scope, encodeChoice(choice), String(page), searched ? 's' : 'n'];
}

export function decodePlace(args: readonly string[]): ListPlace | undefined {
  const [rawScope, rawChoice, rawPage, rawSearched] = args;
  const scope = SCOPES.find((s) => s === rawScope);
  const choice = decodeChoice(rawChoice);
  if (scope === undefined || choice === undefined) return undefined;
  if (!/^\d{1,6}$/.test(rawPage) || (rawSearched !== 's' && rawSearched !== 'n')) return undefined;
  return { scope, choice, page: Number(rawPage), searched: rawSearched === 's' };
}

export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / BOOKS_PER_PAGE));
}

export function listMessage(place: ListPlace, content: ListContent): ListMessage {
  const { books, total, covers, term } = content;
  const pages = pageCount(total);
  const first = { ...place, page: 0 };
  const { icons = {} } = content;
  const searchLabel = place.searched ? truncate(term ?? 'Search', BUTTON_TERM_LENGTH) : 'Search';
  const top = [
    iconButton(button('search', first, searchLabel, ButtonStyle.Primary), searchLabel, icons.search, '🔍'),
    ...(place.searched
      ? [iconButton(button('clear', { ...first, searched: false }, 'Clear'), 'Clear', icons.clear, '✕')]
      : []),
    iconButton(button('filter', place, 'Filter'), 'Filter', icons.filter),
  ];
  const container = new ContainerBuilder()
    .setAccentColor(COLOR)
    .addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(...top))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(heading(place, content)));

  const files: ListMessage['files'] = [];
  books.forEach((book) => {
    const text = new TextDisplayBuilder().setContent(
      `${plainLine(oneLine(book.title, TITLE_LENGTH))}\n-# ${escapeText(bookLine(book))}`,
    );
    const cover = covers.get(book.id);
    if (cover === undefined) {
      container.addTextDisplayComponents(text);
      return;
    }
    const name = `cover-${book.id}.png`;
    files.push({ attachment: Buffer.from(cover), name });
    container.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(text)
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(`attachment://${name}`)),
    );
  });
  container.addSeparatorComponents(new SeparatorBuilder());

  if (books.length > 0) {
    const select = new StringSelectMenuBuilder()
      .setCustomId(customId('pick', place))
      .setPlaceholder('Open a book from this page…')
      .addOptions(
        books.map((book) =>
          new StringSelectMenuOptionBuilder()
            .setLabel(oneLine(book.title, 100))
            .setDescription(oneLine(bookLine(book), 100))
            .setValue(String(book.id)),
        ),
      );
    container.addActionRowComponents(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select));
  }
  container.addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      button('prev', { ...place, page: Math.max(0, place.page - 1) }, '‹ Prev').setDisabled(place.page === 0),
      button('page', place, `${place.page + 1} / ${pages}`).setDisabled(true),
      button('next', { ...place, page: place.page + 1 }, 'Next ›').setDisabled(place.page + 1 >= pages),
      backToPanel(place.choice),
    ),
  );
  return { flags: MessageFlags.IsComponentsV2, components: [container], attachments: [], files };
}

/** The "coming soon" screen for the Filter button (#100) and for a picked book (#3). */
export function listPlaceholder(title: 'Filter' | 'Book', place: ListPlace): ListMessage {
  const container = new ContainerBuilder()
    .setAccentColor(COLOR)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${title}\nComing soon.`))
    .addSeparatorComponents(new SeparatorBuilder())
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(button('back', place, '‹ Back to list')),
    );
  return { flags: MessageFlags.IsComponentsV2, components: [container], attachments: [], files: [] };
}

export function searchForm(place: ListPlace, term: string | undefined): ModalBuilder {
  const input = new TextInputBuilder()
    .setCustomId(TERM_INPUT)
    .setStyle(TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(MAX_TERM_LENGTH);
  if (term !== undefined) input.setValue(term);
  return new ModalBuilder()
    .setCustomId(customId('query', place))
    .setTitle('Search the library')
    .addLabelComponents(new LabelBuilder().setLabel('Title, author or ISBN').setTextInputComponent(input));
}

function heading(place: ListPlace, { total, term, libraryName }: ListContent): string {
  const library = libraryName ?? (place.choice === 'all' ? 'All libraries' : 'Library');
  let title = place.scope === 'recent' ? 'Recently added' : library;
  if (place.searched) title = `Results for “${truncate(term ?? '', HEADING_TERM_LENGTH)}”`;
  const count = `${total.toLocaleString('en-US')} ${total === 1 ? 'book' : 'books'}`;
  const order = place.scope === 'recent' ? `last ${RECENT_DAYS} days` : 'newest first';
  let empty = '';
  if (total === 0) {
    if (place.searched) empty = '\nNo books match.';
    else if (place.scope === 'recent') empty = `\nNo books added in the last ${RECENT_DAYS} days.`;
    else empty = '\nNo books yet.';
  }
  return `**${escapeText(title)}**\n-# ${count} · ${order}${empty}`;
}

/** "Frank Herbert · 1965 · EPUB, PDF", leaving out what the book lacks. */
function bookLine({ authors, year, formats }: ListedBook): string {
  const parts = [
    truncate(authors.join(', '), AUTHORS_LENGTH),
    year === undefined ? '' : String(year),
    formats.map((f) => f.toUpperCase()).join(', '),
  ].filter((part) => part !== '');
  return parts.length === 0 ? 'Unknown author' : parts.join(' · ');
}

function customId(action: string, place: ListPlace): string {
  return encodeCustomId({ area: 'books', action, args: encodePlace(place) });
}

function button(
  action: string,
  place: ListPlace,
  label: string,
  style: ButtonStyle = ButtonStyle.Secondary,
): ButtonBuilder {
  return new ButtonBuilder().setCustomId(customId(action, place)).setLabel(label).setStyle(style);
}

/** Puts the bot's icon on the button, or `symbol` before `label` when there is none. */
function iconButton(
  button: ButtonBuilder,
  label: string,
  id: string | undefined,
  symbol?: string,
): ButtonBuilder {
  if (id !== undefined) return button.setEmoji({ id }).setLabel(label);
  return button.setLabel(symbol === undefined ? label : `${symbol} ${label}`);
}

function backToPanel(choice: LibraryChoice): ButtonBuilder {
  return new ButtonBuilder()
    .setCustomId(encodeCustomId({ area: 'panel', action: 'home', args: [encodeChoice(choice)] }))
    .setLabel('‹ Back to panel')
    .setStyle(ButtonStyle.Secondary);
}

/** Text shown as written at the start of a line, where Discord would also read headings, lists and quotes. */
function plainLine(text: string): string {
  return escapeText(text).replace(/^(\d*)([#+.-])/, '$1\\$2');
}

/** One line of at most `max` characters; Discord refuses empty labels, so a blank title becomes "Untitled". */
function oneLine(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat === '' ? 'Untitled' : truncate(flat, max);
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
