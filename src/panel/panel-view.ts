// What the /library panel looks like (mockup: docs/mockups/01-library-panel.png), built with Components V2:
// one container holding a heading, the three tiles side by side, a status line, a library select and the
// Search / Recently added / My requests buttons. V2 has no columns, so the tiles are two lines of text,
// a heading line and a small line under it, with each tile padded by spaces of known width to start at
// its own column (see "Tile columns" below). Everything here is pure: a state in, a Discord message out.
// Loading and caching are in ./panel-data.ts, and handling clicks is in ./panel.ts.
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  type MessageEditOptions,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextDisplayBuilder,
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

/** A panel message: Components V2, so it has a container and no content or embeds. */
export interface PanelMessage {
  flags: MessageFlags.IsComponentsV2;
  components: NonNullable<MessageEditOptions['components']>;
}

/** Discord allows 25 select options: "All libraries" and 24 libraries. */
export const MAX_LIBRARIES = 24;

const COLOR = 0xe67e22;
const RED_LINE = '\u001b[31m';
const RESET = '\u001b[0m';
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

export function panelMessage(state: PanelState, choice: LibraryChoice, now = Date.now()): PanelMessage {
  const tiles = state.tiles;
  const libraries = tiles?.libraries ?? [];
  const picked = resolveChoice(choice, libraries);
  const loadingWithoutNumbers = state.kind === 'loading' && tiles === undefined;

  const enabled = state.kind !== 'failed' && !loadingWithoutNumbers;
  const noLibraries = tiles !== undefined && libraries.length === 0;
  const rows: ActionRowBuilder<StringSelectMenuBuilder | ButtonBuilder>[] = [];
  if (tiles === undefined || state.kind === 'failed') {
    // Nothing to offer yet, or the load failed: a disabled select showing "All libraries".
    rows.push(selectRow([], 'all', true));
  } else if (libraries.length === 1) {
    // Nothing to choose: the one library, in a select that can't be opened.
    rows.push(selectRow(libraries, libraries[0].id, true, false));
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

  const container = new ContainerBuilder()
    .setAccentColor(COLOR)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent('## BookOrbit library\nFind a book, or ask the admins to add one.'),
    )
    .addSeparatorComponents(roomySeparator())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(tileLines(tileTexts(state, now))))
    .addSeparatorComponents(roomySeparator());
  const status = statusLine(state, libraries);
  if (status !== undefined) container.addTextDisplayComponents(new TextDisplayBuilder().setContent(status));
  // The select and the buttons are two rows; an invisible separator between them gives the select some room.
  rows.forEach((row, i) => {
    if (i > 0) container.addSeparatorComponents(roomySeparator(false));
    container.addActionRowComponents(row);
  });
  return { flags: MessageFlags.IsComponentsV2, components: [container] };
}

/** The "coming soon" screen a panel button opens until its own issue builds the real one. */
export function placeholderMessage(screen: PlaceholderScreen, choice: LibraryChoice): PanelMessage {
  const titles: Record<PlaceholderScreen, string> = {
    search: 'Search',
    recent: 'Recently added',
    requests: 'My requests',
  };
  const back = new ButtonBuilder()
    .setCustomId(encodeCustomId({ area: 'panel', action: 'home', args: [encodeChoice(choice)] }))
    .setLabel('‹ Back to panel')
    .setStyle(ButtonStyle.Secondary);
  const container = new ContainerBuilder()
    .setAccentColor(COLOR)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${titles[screen]}\nComing soon.`))
    .addSeparatorComponents(roomySeparator())
    .addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(back));
  return { flags: MessageFlags.IsComponentsV2, components: [container] };
}

/** Room between two parts of the panel: large with a line in the middle, or just small spacing without one. */
function roomySeparator(line = true): SeparatorBuilder {
  return new SeparatorBuilder()
    .setDivider(line)
    .setSpacing(line ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small);
}

/** One tile: a headline and the small label under it. */
interface TileText {
  headline: string;
  label: string;
}

function tileTexts(state: PanelState, now: number): [TileText, TileText, TileText] {
  const { tiles } = state;
  if (tiles === undefined) {
    if (state.kind === 'loading') {
      return [
        { headline: '…', label: 'counting books' },
        { headline: '…', label: 'fetching your newest books' },
        { headline: '…', label: 'fetching your requests' },
      ];
    }
    return [
      { headline: '–', label: 'books' },
      { headline: '–', label: 'newest book' },
      { headline: '–', label: 'your requests' },
    ];
  }
  const newest = tiles.newest
    ? {
        // A blank title would leave an empty pair of bold marks, which Discord shows as "****".
        headline: tiles.newest.title.trim() === '' ? '–' : titleForTile(tiles.newest.title),
        label: `newest book · ${ageText(tiles.newest.addedAt, now)}`,
      }
    : { headline: '–', label: 'newest book' };
  // No request client yet (#69), so nobody has requests to show.
  return [
    { headline: tiles.total.toLocaleString('en-US'), label: 'books' },
    newest,
    { headline: '–', label: 'no requests made' },
  ];
}

/** The line under the tiles: BookOrbit's state, or a note that there are no libraries. */
function statusLine(state: PanelState, libraries: readonly PanelLibrary[]): string | undefined {
  if (state.kind === 'loading') return 'Waiting for BookOrbit to respond…';
  if (state.kind === 'failed') {
    return `\`\`\`ansi\n${RED_LINE}Could not fetch BookOrbit. Retry with 🔄.${RESET}\n\`\`\``;
  }
  if (libraries.length === 0)
    return 'No libraries available. Ask an admin to give the bot access to a library.';
  return undefined;
}

/** The whole title when it fits the middle column, otherwise its short form (and "…" if even that is too long). */
export function titleForTile(title: string): string {
  const oneLine = title.replace(/\s+/g, ' ').trim();
  return fits(oneLine, HEADLINE_STYLE, NEWEST_COLUMN) ? oneLine : shortTitle(oneLine);
}

/**
 * A shorter form of a book title for a tile: drops the subtitle ("Frankenstein; or, the Modern Prometheus"
 * becomes "Frankenstein", "Dune: Book One" becomes "Dune") and a trailing ", or ...".
 */
export function shortTitle(title: string): string {
  const main = title
    .split(/\s*(?:;|: | - | \()/)[0]
    .replace(/,\s*or\b.*$/i, '')
    .trim();
  return main === '' ? title : main;
}

/** How long ago, such as "11d ago". Fixed text, since Discord's live timestamps can't be padded to a width. */
export function ageText(iso: string, now: number): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return 'recently';
  const minutes = Math.max(0, Math.floor((now - ms) / 60_000));
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / (60 * 24))}d ago`;
}

// --- Tile columns ---------------------------------------------------------------------------------------
// Discord has no columns, so each tile is padded with spaces of known width (em, en, thin and hair spaces)
// to start at its column. Character widths are estimates for Discord's font, and the spaceScale of each line
// was measured in Discord, so the three tiles' headlines and labels start at the same place. If Discord
// changes its font, re-measure: only these numbers need to change.

/** Column widths in pixels: the middle one, with the book title, gets the most room. */
export const COLUMNS_PX = [130, 330, 170] as const;
const NEWEST_COLUMN = 1;
const BASE_PX = 16;
const graphemes = new Intl.Segmenter();
// spaceScale: how wide a space really is next to its font size, measured in Discord. Small text's spaces
// come out wider than their size says.
const HEADLINE_STYLE = { prefix: '### ', px: BASE_PX * 1.25, bold: true, spaceScale: 1 };
const LABEL_STYLE = { prefix: '-# ', px: BASE_PX * 0.8, bold: false, spaceScale: 1.18 };
type LineStyle = typeof HEADLINE_STYLE;

// Nudges (in pixels) of where each label starts, found by eye in Discord: the requests label sits one space
// further left.
const LABEL_SHIFT_PX = [0, 0, -0.5 * BASE_PX * 0.8 * 1.18] as const;

/** Spaces of each width as a fraction of the font size, widest first. */
const SPACES: readonly (readonly [string, number])[] = [
  ['\u2003', 1],
  ['\u2002', 0.5],
  ['\u2009', 0.2],
  ['\u200a', 0.1],
];

/** Rough width of a character in ems. */
function emWidth(ch: string): number {
  if ("ilj.,'!|:;".includes(ch)) return 0.25;
  if ('ftr()'.includes(ch)) return 0.33;
  if (ch === ' ') return 0.28;
  if ('mw'.includes(ch)) return 0.8;
  if ('MW'.includes(ch)) return 0.9;
  if (ch >= 'A' && ch <= 'Z') return 0.64;
  if (ch >= '0' && ch <= '9') return 0.56;
  if ('·–…'.includes(ch)) return 0.5;
  return 0.54;
}

function textPx(text: string, style: LineStyle): number {
  return Array.from(text).reduce((sum, ch) => sum + emWidth(ch) * style.px, 0);
}

/** Whether the text fits in its column, with a little room to spare. */
function fits(text: string, style: LineStyle, column: number): boolean {
  return textPx(text, style) <= COLUMNS_PX[column] - 4;
}

/**
 * Cuts text that doesn't fit its column and ends it with "…": at a word end where there is one, otherwise
 * mid-word. Cuts between graphemes, so an emoji is never split.
 */
function fit(text: string, style: LineStyle, column: number): string {
  if (fits(text, style, column)) return text;
  const chars = Array.from(graphemes.segment(text), (s) => s.segment);
  let end = chars.length - 1;
  while (end > 1 && !fits(`${chars.slice(0, end).join('')}…`, style, column)) end -= 1;
  const space = chars.lastIndexOf(' ', end);
  const cut = chars.slice(0, space > 0 ? space : end).join('');
  return `${cut.replace(/[\s,;:–—-]+$/, '')}…`;
}

/** Makes Discord show the text as written instead of reading it as formatting, a link or a mention. */
function escapeText(text: string): string {
  return text.replace(/[\\*_~`|<>[\]]/g, '\\$&');
}

/** Spaces that add up to about `gapPx` pixels on a line of this style. */
function gap(gapPx: number, style: LineStyle): string {
  let left = gapPx;
  let out = '';
  for (const [space, em] of SPACES) {
    const width = em * style.px * style.spaceScale;
    const n = Math.max(0, Math.floor(left / width));
    out += space.repeat(n);
    left -= n * width;
  }
  return out;
}

function tileLine(cells: string[], style: LineStyle, shift: readonly number[] = [0, 0, 0]): string {
  const fitted = cells.map((cell, i) => fit(cell, style, i));
  const text = fitted
    .map((cell, i) => {
      // Escaped only now: the backslashes take no room, so widths are measured without them.
      const escaped = escapeText(cell);
      const shown = style.bold ? `**${escaped}**` : escaped;
      return i === fitted.length - 1
        ? shown
        : shown + gap(COLUMNS_PX[i] - textPx(cell, style) + shift[i + 1] - shift[i], style);
    })
    .join('');
  return style.prefix + text;
}

/** The three tiles: all headlines on one line, all labels under them. */
function tileLines(tiles: [TileText, TileText, TileText]): string {
  return [
    tileLine(
      tiles.map((t) => t.headline),
      HEADLINE_STYLE,
    ),
    tileLine(
      tiles.map((t) => t.label),
      LABEL_STYLE,
      LABEL_SHIFT_PX,
    ),
  ].join('\n');
}

function selectRow(
  libraries: readonly PanelLibrary[],
  picked: LibraryChoice,
  disabled: boolean,
  withAll = true,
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
    .addOptions(
      ...(withAll ? [option('all', 'All libraries')] : []),
      ...libraries.map((l) => option(l.id, l.name)),
    );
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

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
