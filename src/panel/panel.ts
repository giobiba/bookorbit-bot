// The /library panel (#2): opens it, and handles its buttons and select. Each click replaces the panel's
// content in the same private message. The library the member picked travels in the buttons' customIds
// ("panel:search:2", or "panel:search:all"), so nothing is stored and a new /library starts over.
//
// Replying: the first answer must reach Discord within 3 seconds, so the panel is sent at once with the
// numbers it has (or "…") and edited when BookOrbit answers. After PANEL_TIMEOUT_MS without an answer, it
// is edited into the failed state, whose refresh button starts over.
import {
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  MessageFlags,
  type StringSelectMenuInteraction,
} from 'discord.js';

import type { BookOrbitApi } from '../bookorbit/api.js';
import type { CustomId } from '../interactions/custom-id.js';
import { logger } from '../shared/logger.js';
import { UserFacingError } from '../shared/user-errors.js';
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
}

type PanelInteraction = ButtonInteraction | StringSelectMenuInteraction;

export interface Panel {
  /** Handles /library. */
  open(interaction: ChatInputCommandInteraction): Promise<void>;
  /** Handles a click or pick on a "panel:..." customId. */
  handle(interaction: PanelInteraction, id: CustomId): Promise<void>;
}

export function createPanel(bookOrbit: BookOrbitApi, options: PanelOptions = {}): Panel {
  const data = new PanelData(bookOrbit, options.now);
  const timeoutMs = options.timeoutMs ?? PANEL_TIMEOUT_MS;

  /**
   * Shows the panel with what is cached, then, when that is old or missing, edits it once BookOrbit answers
   * (or does not). `first` sends the first answer: a reply to /library, an update of the message otherwise.
   */
  async function show(
    interaction: ChatInputCommandInteraction | PanelInteraction,
    choice: LibraryChoice,
  ): Promise<void> {
    const cached = data.peek();
    if (cached?.fresh === true) {
      await first(interaction, panelMessage({ kind: 'ready', tiles: cached.tiles }, choice));
      return;
    }
    await first(
      interaction,
      panelMessage({ kind: 'loading', ...(cached && { tiles: cached.tiles }) }, choice),
    );
    const state = await settle(cached);
    await interaction.editReply(panelMessage(state, choice));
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

  return {
    open: (interaction) => show(interaction, 'all'),

    async handle(interaction, id): Promise<void> {
      if (interaction.isStringSelectMenu()) {
        const choice = decodeChoice(interaction.values[0]);
        if (id.action !== 'library' || choice === undefined) throw new UserFacingError('EXPIRED');
        await show(interaction, choice);
        return;
      }
      const choice = decodeChoice(id.args[0]);
      if (choice === undefined) throw new UserFacingError('EXPIRED');
      const screen = PLACEHOLDER_SCREENS.find((s) => s === id.action);
      if (id.action === 'home' || id.action === 'refresh') {
        await show(interaction, choice);
      } else if (screen !== undefined) {
        await interaction.update(placeholderMessage(screen, choice));
      } else {
        throw new UserFacingError('EXPIRED');
      }
    },
  };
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
