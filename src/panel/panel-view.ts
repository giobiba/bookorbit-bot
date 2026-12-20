// What the /library panel looks like (mockup: docs/mockups/01-library-panel.png): an embed whose three
// inline fields are the tiles, a library select, and the Search / Recently added / My requests buttons.
// Everything here is pure: a state in, a Discord message out. Loading and caching are in ./panel-data.ts,
// and handling clicks is in ./panel.ts.
import {
  ActionRowBuilder,
  type APIEmbedField,
  type BaseMessageOptions,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} from 'discord.js';

import { encodeCustomId } from '../interactions/custom-id.js';

export interface PanelLibrary {
  id: number;
  name: string;
}

/** The numbers on the tiles and the libraries the select offers, loaded together. */
export interface PanelTiles {
  /** Books in all libraries the bot can open. */
  total: number;
  /** The newest book, when BookOrbit has any. */
  newest?: { title: string; addedAt: string };
  libraries: PanelLibrary[];
}

/** What the panel shows: waiting for BookOrbit, the numbers, or a failed load (with older numbers, if any). */
export type PanelState =
  | { kind: 'loading'; tiles?: PanelTiles }
  | { kind: 'ready'; tiles: PanelTiles }
  | { kind: 'failed'; tiles?: PanelTiles };

/** The library the member picked for Search and Recently added. */
export type LibraryChoice = 'all' | number;

export const PLACEHOLDER_SCREENS = ['search', 'recent', 'requests'] as const;
export type PlaceholderScreen = (typeof PLACEHOLDER_SCREENS)[number];

/** Discord allows 25 select options: "All libraries" and 24 libraries. */
export const MAX_LIBRARIES = 24;

const COLOR = 0xe67e22;
const RED_LINE = '\u001b[31m';
const RESET = '\u001b[0m';
const MAX_TITLE_LENGTH = 22;
const MAX_LIBRARY_NAME_LENGTH = 80;

export function encodeChoice(choice: LibraryChoice): string {
  return String(choice);
}

/** The choice a customId argument stands for, or undefined if it is not one. */
export function decodeChoice(raw: string | undefined): LibraryChoice | undefined {
  if (raw === 'all') return 'all';
  if (raw === undefined || !/^[1-9]\d{0,15}$/.test(raw)) return undefined;
  return Number(raw);
}

/** `choice` if the member can still pick that library, otherwise all libraries. */
export function resolveChoice(choice: LibraryChoice, libraries: readonly PanelLibrary[]): LibraryChoice {
  return choice !== 'all' && libraries.some((l) => l.id === choice) ? choice : 'all';
}

export function panelMessage(state: PanelState, choice: LibraryChoice): BaseMessageOptions {
  const tiles = state.tiles;
  const libraries = tiles?.libraries ?? [];
  const picked = resolveChoice(choice, libraries);
  const loadingWithoutNumbers = state.kind === 'loading' && tiles === undefined;
  const embed = new EmbedBuilder()
    .setColor(COLOR)
    .setTitle('BookOrbit library')
    .setDescription('Find a book, or ask the admins to add one.')
    .addFields(...tileFields(state), ...statusFields(state, libraries));

  const enabled = state.kind !== 'failed' && !loadingWithoutNumbers;
  const noLibraries = tiles !== undefined && libraries.length === 0;
  const rows: ActionRowBuilder<StringSelectMenuBuilder | ButtonBuilder>[] = [];
  if (tiles === undefined || state.kind === 'failed') {
    // Nothing to offer yet, or the load failed: a disabled select showing "All libraries".
    rows.push(selectRow([], 'all', true));
  } else if (libraries.length >= 2) {
    rows.push(selectRow(libraries, picked, false));
  }
  const arg = encodeChoice(picked);
  const buttons = [
    button('search', arg, 'Search', ButtonStyle.Primary, !enabled || noLibraries),
    button('recent', arg, 'Recently added', ButtonStyle.Secondary, !enabled || noLibraries),
    button('requests', arg, 'My requests', ButtonStyle.Secondary, !enabled),
  ];
  // Only after a failed load: the one control that still works.
  if (state.kind === 'failed') {
    buttons.push(
      new ButtonBuilder()
        .setCustomId(encodeCustomId({ area: 'panel', action: 'refresh', args: [arg] }))
        .setEmoji('🔄')
        .setStyle(ButtonStyle.Secondary),
    );
  }
  rows.push(new ActionRowBuilder<StringSelectMenuBuilder | ButtonBuilder>().addComponents(...buttons));
  return { embeds: [embed], components: rows };
}

/** The "coming soon" screen a panel button opens until its own issue builds the real one. */
export function placeholderMessage(screen: PlaceholderScreen, choice: LibraryChoice): BaseMessageOptions {
  const titles: Record<PlaceholderScreen, string> = {
    search: 'Search',
    recent: 'Recently added',
    requests: 'My requests',
  };
  const embed = new EmbedBuilder().setColor(COLOR).setTitle(titles[screen]).setDescription('Coming soon.');
  const back = new ButtonBuilder()
    .setCustomId(encodeCustomId({ area: 'panel', action: 'home', args: [encodeChoice(choice)] }))
    .setLabel('‹ Back to panel')
    .setStyle(ButtonStyle.Secondary);
  return { embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(back)] };
}

function tileFields(state: PanelState): APIEmbedField[] {
  const { tiles } = state;
  if (tiles === undefined) {
    if (state.kind === 'loading') {
      return [
        tile('…', 'counting books'),
        tile('…', 'fetching your newest books'),
        tile('…', 'fetching your requests'),
      ];
    }
    return [tile('–', 'books'), tile('–', 'newest book'), tile('–', 'your requests')];
  }
  const only = tiles.libraries.length === 1 ? tiles.libraries[0] : undefined;
  const booksLabel =
    tiles.libraries.length === 0 ? 'books' : `books in ${only ? only.name : 'all libraries'}`;
  const newest = tiles.newest
    ? tile(
        truncate(tiles.newest.title, MAX_TITLE_LENGTH),
        `newest book · ${relativeTime(tiles.newest.addedAt)}`,
      )
    : tile('–', 'newest book');
  // No request client yet (#69), so nobody has requests to show.
  const requests = tile('–', 'no requests made');
  return [tile(tiles.total.toLocaleString('en-US'), booksLabel), newest, requests];
}

/** The line under the tiles: BookOrbit's state, the only library's name, or a note that there is none. */
function statusFields(state: PanelState, libraries: readonly PanelLibrary[]): APIEmbedField[] {
  const line = statusLine(state, libraries);
  return line === undefined ? [] : [{ name: '\u200b', value: line }];
}

function statusLine(state: PanelState, libraries: readonly PanelLibrary[]): string | undefined {
  if (state.kind === 'loading') return 'Waiting for BookOrbit to respond…';
  if (state.kind === 'failed') {
    return `\`\`\`ansi\n${RED_LINE}Could not fetch BookOrbit. Retry with 🔄.${RESET}\n\`\`\``;
  }
  if (libraries.length === 0)
    return 'No libraries available. Ask an admin to give the bot access to a library.';
  if (libraries.length === 1) return `Library: ${libraries[0].name}`;
  return undefined;
}

function tile(headline: string, label: string): APIEmbedField {
  return { name: headline, value: label, inline: true };
}

function selectRow(
  libraries: readonly PanelLibrary[],
  picked: LibraryChoice,
  disabled: boolean,
): ActionRowBuilder<StringSelectMenuBuilder> {
  const option = (value: LibraryChoice, name: string): StringSelectMenuOptionBuilder =>
    new StringSelectMenuOptionBuilder()
      .setLabel(`Library: ${truncate(name, MAX_LIBRARY_NAME_LENGTH)}`)
      .setValue(encodeChoice(value))
      .setDefault(value === picked);
  const select = new StringSelectMenuBuilder()
    .setCustomId(encodeCustomId({ area: 'panel', action: 'library', args: [] }))
    .setPlaceholder('Library: All libraries')
    .setDisabled(disabled)
    .addOptions(option('all', 'All libraries'), ...libraries.map((l) => option(l.id, l.name)));
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select);
}

function button(
  action: string,
  arg: string,
  label: string,
  style: ButtonStyle,
  disabled: boolean,
): ButtonBuilder {
  return new ButtonBuilder()
    .setCustomId(encodeCustomId({ area: 'panel', action, args: [arg] }))
    .setLabel(label)
    .setStyle(style)
    .setDisabled(disabled);
}

/** Discord shows "2 days ago" itself, and keeps it current. */
function relativeTime(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 'recently' : `<t:${Math.floor(ms / 1000)}:R>`;
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
