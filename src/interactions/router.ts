// Sends each incoming interaction to its handler: slash commands to src/commands, and buttons,
// selects and forms to the handler for their customId area.
//
// runInteraction wraps every handler (#20): it labels the interaction's log lines, logs one line when
// it finishes, and turns any error into a private reply with a code and a ref (src/shared/user-errors.ts).
import type { Interaction } from 'discord.js';
import { MessageFlags } from 'discord.js';

import { commands } from '../commands/index.js';
import type { AppContext } from '../commands/types.js';
import type { LogContext } from '../shared/log-context.js';
import { withLogContext } from '../shared/log-context.js';
import { logger } from '../shared/logger.js';
import { notImplementedAsync } from '../shared/not-implemented.js';
import { classifyError, newErrorRef, userErrorText, UserFacingError } from '../shared/user-errors.js';
import { decodeCustomId } from './custom-id.js';

/** The handler for every incoming interaction, with logging and error replies. */
export function createInteractionHandler(context: AppContext): (interaction: Interaction) => Promise<void> {
  return (interaction) => runInteraction(interaction, (i) => routeInteraction(i, context));
}

export function routeInteraction(interaction: Interaction, context: AppContext): Promise<void> {
  if (interaction.isChatInputCommand()) {
    const command = commands.find((c) => c.name === interaction.commandName);
    // A command Discord still lists but the bot dropped (global commands update slowly).
    if (command === undefined) return Promise.reject(new UserFacingError('EXPIRED'));
    return command.execute(interaction, context);
  }
  if (interaction.isButton() || interaction.isStringSelectMenu()) {
    const id = decodeCustomId(interaction.customId);
    // Not one of ours, or from a panel the bot no longer knows (old message, older version of the bot).
    if (id === undefined) return Promise.reject(new UserFacingError('EXPIRED'));
    if (id.area === 'panel' || id.area === 'books') return context.panel.handle(interaction, id);
    return Promise.reject(new UserFacingError('EXPIRED'));
  }
  if (interaction.isModalSubmit()) {
    const id = decodeCustomId(interaction.customId);
    if (id?.area === 'books') return context.panel.submit(interaction, id);
  }
  return notImplementedAsync('routeInteraction for forms (#18)');
}

/** What was used, for the logs: "/library", or a customId's area and action such as "panel:search". */
export function describeAction(interaction: Interaction): string {
  if (interaction.isChatInputCommand() || interaction.isAutocomplete()) return `/${interaction.commandName}`;
  if (interaction.isMessageComponent() || interaction.isModalSubmit()) {
    // Only area and action: the remaining parts can hold ids or typed values.
    return interaction.customId.split(':').slice(0, 2).join(':');
  }
  return 'unknown';
}

function logContextFor(interaction: Interaction): LogContext {
  return {
    interactionId: interaction.id,
    userId: interaction.user.id,
    ...(interaction.guildId !== null ? { guildId: interaction.guildId } : {}),
    action: describeAction(interaction),
  };
}

/** Runs `handler` for one interaction with logging and error replies. Never rejects. */
export async function runInteraction(
  interaction: Interaction,
  handler: (interaction: Interaction) => Promise<void>,
): Promise<void> {
  await withLogContext(logContextFor(interaction), async () => {
    const started = performance.now();
    try {
      await handler(interaction);
      logger.info({ ok: true, ms: Math.round(performance.now() - started) }, 'interaction done');
    } catch (err) {
      const ms = Math.round(performance.now() - started);
      const code = classifyError(err);
      const ref = newErrorRef();
      // Expected refusals (read-only, not linked, BookOrbit down) are warnings; only bugs are errors.
      if (code !== 'INTERNAL') {
        logger.warn({ ok: false, ms, code, ref, err }, 'interaction refused');
      } else {
        logger.error({ ok: false, ms, code, ref, err }, 'interaction failed');
      }
      await replyPrivately(interaction, userErrorText(code, ref));
    }
  });
}

async function replyPrivately(interaction: Interaction, content: string): Promise<void> {
  const message = { content, flags: MessageFlags.Ephemeral } as const;
  try {
    if (interaction.isAutocomplete()) {
      // Autocomplete cannot show a message; an empty list beats Discord's "Loading options failed".
      if (!interaction.responded) await interaction.respond([]);
    } else if (!interaction.isRepliable()) {
      return;
    } else if (interaction.replied || interaction.deferred) {
      await interaction.followUp(message);
    } else {
      await interaction.reply(message);
    }
  } catch (replyErr) {
    // Usually the interaction expired (Discord allows 3 seconds for the first reply).
    logger.warn({ err: replyErr }, 'could not send the error reply');
  }
}
