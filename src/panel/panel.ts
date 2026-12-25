// The /library panel (#2): opens it, and handles its buttons and select. Each click replaces the panel's
// content in the same private message; Search and Recently added open the library list (./list.ts). The library the member picked travels in the buttons' customIds
// ("panel:search:2", or "panel:search:all"), so nothing is stored and a new /library starts over.
//
// Replying: the first answer must reach Discord within 3 seconds, so the panel is sent at once with the
// numbers it has (or "…") and edited when BookOrbit answers. After PANEL_TIMEOUT_MS without an answer, it
// is edited into the failed state, whose refresh button starts over. A click made while the panel waits
// takes over the message: the older answer is then dropped.
import {
  type APIMessageTopLevelComponent,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  MessageFlags,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from 'discord.js';

import type { BookOrbitApi } from '../bookorbit/api.js';
import { disableAll } from '../interactions/busy.js';
import type { CustomId } from '../interactions/custom-id.js';
import { createIdleDeleter } from '../interactions/idle.js';
import { logger } from '../shared/logger.js';
import { UserFacingError } from '../shared/user-errors.js';
import { type Icons, isRejectedIcon } from './icons.js';
import { createBookList } from './list.js';
import { PanelData } from './panel-data.js';
import {
  decodeChoice,
  type LibraryChoice,
  type PanelMessage,
  panelMessage,
  type PanelState,
  PLACEHOLDER_SCREENS,
  placeholderMessage,
} from './panel-view.js';

/** How long the panel waits for BookOrbit before it shows the failed state. */
export const PANEL_TIMEOUT_MS = 10_000;

export interface PanelOptions {
  timeoutMs?: number;
  now?: () => number;
  /** Read on every list, as the icons arrive after the bot has logged in. */
  icons?: () => Icons;
  /** Discord refused a message because of one of those icons. */
  onIconsRejected?: () => void;
}

type PanelInteraction = ButtonInteraction | StringSelectMenuInteraction;

export interface Panel {
  /** Handles /library. */
  open(interaction: ChatInputCommandInteraction): Promise<void>;
  /** Handles a click or pick on a "panel:..." or "books:..." customId. */
  handle(interaction: PanelInteraction, id: CustomId): Promise<void>;
  /** Handles the list's search form. */
  submit(interaction: ModalSubmitInteraction, id: CustomId): Promise<void>;
}

export function createPanel(bookOrbit: BookOrbitApi, options: PanelOptions = {}): Panel {
  const data = new PanelData(bookOrbit, options.now);
  const timeoutMs = options.timeoutMs ?? PANEL_TIMEOUT_MS;
  /** Panels waiting for BookOrbit: panel key to the id of the interaction that will edit it. */
  const waiting = new Map<string, string>();
  const idle = createIdleDeleter();
  const list = createBookList(
    bookOrbit,
    {
      claim: (message, id) => waiting.set(message, id),
      holds: (message, id) => waiting.get(message) === id,
      release: (message) => waiting.delete(message),
    },
    async (id) => {
      // Nothing is cached after a restart; without BookOrbit the heading just says "Library".
      const tiles = data.peek()?.tiles ?? (await data.load().catch(() => undefined));
      return tiles?.libraries.find((l) => l.id === id)?.name;
    },
    options.icons ?? (() => ({})),
  );

  /**
   * Shows the panel with what is cached, then, when that is old or missing, edits it once BookOrbit answers
   * (or does not). `first` sends the first answer: a reply to /library, an update of the message otherwise.
   */
  async function show(
    interaction: ChatInputCommandInteraction | PanelInteraction,
    choice: LibraryChoice,
  ): Promise<void> {
    const panel = panelKey(interaction);
    waiting.delete(panel);
    const cached = data.peek();
    if (cached?.fresh === true) {
      await first(interaction, panelMessage({ kind: 'ready', tiles: cached.tiles }, choice));
      return;
    }
    // Claimed before the first await, so a click handled during it is seen as newer.
    waiting.set(panel, interaction.id);
    await first(
      interaction,
      locked(panelMessage({ kind: 'loading', ...(cached && { tiles: cached.tiles }) }, choice)),
    );
    const state = await settle(cached);
    if (waiting.get(panel) !== interaction.id) return;
    waiting.delete(panel);
    try {
      await interaction.editReply(panelMessage(state, choice));
    } catch (err) {
      // The loading panel is locked. The failed state has a refresh button.
      const failed = panelMessage({ kind: 'failed', ...(cached && { tiles: cached.tiles }) }, choice);
      await interaction.editReply(failed).catch((retryErr: unknown) => {
        logger.warn({ err: retryErr }, 'could not unlock the panel');
      });
      throw err;
    }
  }

  /** The loaded state, or the failed one when BookOrbit errors or is slower than the timeout. */
  async function settle(cached: ReturnType<PanelData['peek']>): Promise<PanelState> {
    const failed: PanelState = { kind: 'failed', ...(cached && { tiles: cached.tiles }) };
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => {
        resolve('timeout');
      }, timeoutMs);
    });
    try {
      const result = await Promise.race([data.load(), timeout]);
      if (result === 'timeout') {
        logger.warn({ timeoutMs }, 'BookOrbit did not answer for the panel in time');
        return failed;
      }
      return { kind: 'ready', tiles: result };
    } catch (err) {
      logger.warn({ err }, 'could not load the panel from BookOrbit');
      return failed;
    } finally {
      clearTimeout(timer);
    }
  }

  /** A click or pick on a "panel:..." or "books:..." customId. */
  async function click(interaction: PanelInteraction, id: CustomId): Promise<void> {
    if (id.area === 'books') {
      await list.handle(interaction, panelKey(interaction), id);
      return;
    }
    if (interaction.isStringSelectMenu()) {
      const choice = decodeChoice(interaction.values[0]);
      if (id.action !== 'library' || choice === undefined) throw new UserFacingError('EXPIRED');
      await show(interaction, choice);
      return;
    }
    const choice = decodeChoice(id.args[0]);
    if (choice === undefined) throw new UserFacingError('EXPIRED');
    const screen = PLACEHOLDER_SCREENS.find((s) => s === id.action);
    if (id.action === 'search' || id.action === 'recent') {
      const scope = id.action === 'recent' ? 'recent' : 'all';
      await list.open(interaction, panelKey(interaction), { scope, choice, page: 0, searched: false });
    } else if (id.action === 'home' || id.action === 'refresh') {
      await show(interaction, choice);
    } else if (screen !== undefined) {
      waiting.delete(panelKey(interaction));
      await interaction.update(placeholderMessage(screen, choice));
    } else {
      throw new UserFacingError('EXPIRED');
    }
  }

  /** Passes errors on, after telling when an icon was the reason. */
  function watchIcons(work: Promise<void>): Promise<void> {
    return work.catch((err: unknown) => {
      if (isRejectedIcon(err)) options.onIconsRejected?.();
      throw err;
    });
  }

  return {
    open: (interaction) => idle.use(panelKey(interaction), () => show(interaction, 'all'), interaction),

    handle(interaction, id): Promise<void> {
      // The list's Search button opens a form, which leaves no reply of its own to delete.
      const opensForm = id.area === 'books' && id.action === 'search';
      return idle.use(
        panelKey(interaction),
        () => watchIcons(click(interaction, id)),
        opensForm ? undefined : interaction,
      );
    },

    submit: (interaction, id) =>
      idle.use(
        panelKey(interaction),
        () => watchIcons(list.submit(interaction, panelKey(interaction), id)),
        interaction,
      ),
  };
}

/** The loading panel, with nothing to click until the numbers are in. */
function locked(message: PanelMessage): PanelMessage {
  const components = message.components.map((c) => ('toJSON' in c ? c.toJSON() : c));
  return { ...message, components: disableAll(components as APIMessageTopLevelComponent[]) };
}

/**
 * Which panel message an interaction is about. A click names the /library command that made its message, so
 * it matches the key the command itself used.
 */
function panelKey(
  interaction: ChatInputCommandInteraction | PanelInteraction | ModalSubmitInteraction,
): string {
  if (interaction.isChatInputCommand()) return interaction.id;
  return interaction.message?.interactionMetadata?.id ?? interaction.message?.id ?? interaction.id;
}

/** The first answer: a private reply to /library, or an update of the panel message for a click. */
function first(
  interaction: ChatInputCommandInteraction | PanelInteraction,
  message: PanelMessage,
): Promise<unknown> {
  if (interaction.isChatInputCommand()) {
    return interaction.reply({
      ...message,
      flags: MessageFlags.Ephemeral | ((message as { flags?: number }).flags ?? 0),
    } as never);
  }
  return interaction.update(message);
}
