// Starts the bot: loads config, registers the slash commands, logs the Discord client in
// and routes interactions.
import { type ApplicationEmojiManager, Client, Events, GatewayIntentBits } from 'discord.js';

import { BookOrbitClient } from './bookorbit/client.js';
import { createSafeFetch } from './bookorbit/safety.js';
import { clearGuildCommands, registerCommands } from './commands/index.js';
import { inviteUrl } from './commands/invite-url.js';
import { disabledFeatures, loadConfig } from './config/config.js';
import { createInteractionHandler } from './interactions/router.js';
import { type Icons, loadIcons } from './panel/icons.js';
import { createPanel } from './panel/panel.js';
import { installCrashHandlers, watchDiscordClient } from './shared/crash-handlers.js';
import { formatDuration } from './shared/duration.js';
import { configureLogger, logger } from './shared/logger.js';

/** Rejects with a ConfigError, before anything starts, when the environment is invalid. */
export async function main(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const config = loadConfig(env);
  installCrashHandlers(logger);
  configureLogger(config.log);

  const { readOnly, dryRun } = config.bookorbit.safety;
  logger.info({ readOnly, dryRun, undoWindow: formatDuration(config.undoWindowMs) }, 'config loaded');
  for (const note of disabledFeatures(config)) logger.warn(note);

  // Storage (#19) opens here, before the Discord client starts.

  const { token, clientId, guildId } = config.discord;
  await registerCommands({ token, clientId, ...(guildId !== undefined && { guildId }) });
  logger.info({ scope: guildId === undefined ? 'global' : 'one server' }, 'slash commands registered');

  const bookOrbit = new BookOrbitClient({
    baseUrl: config.bookorbit.url,
    apiKey: config.bookorbit.apiKey,
    fetch: createSafeFetch(config.bookorbit.safety),
  });
  // Buttons show text until the icons are there, and for good when they can't be uploaded.
  let icons: Icons = {};
  let emojis: ApplicationEmojiManager | undefined;
  const refreshIcons = (): void => {
    const manager = emojis;
    if (manager === undefined) return;
    icons = {};
    void (async () => {
      icons = await loadIcons(manager);
    })().catch((err: unknown) => {
      logger.warn({ err }, 'could not load the button icons');
    });
  };
  const panel = createPanel(bookOrbit, { icons: () => icons, onIconsRejected: refreshIcons });
  const handleInteraction = createInteractionHandler({ panel });

  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  watchDiscordClient(client, logger);
  client.on(Events.InteractionCreate, (interaction) => {
    void handleInteraction(interaction);
  });
  client.once(Events.ClientReady, (ready) => {
    logger.info({ bot: ready.user.tag, servers: ready.guilds.cache.size }, 'discord ready');
    emojis = ready.application.emojis;
    refreshIcons();
    if (guildId !== undefined) return;
    // Global registration: drop copies left on single servers by an earlier one-server run.
    clearGuildCommands({ token, clientId, guildIds: [...ready.guilds.cache.keys()] }).catch(
      (err: unknown) => {
        logger.warn({ err }, 'could not clear old per-server commands');
      },
    );
  });
  // Before login, so the link is in the log even when login fails.
  logger.info({ inviteUrl: inviteUrl(clientId) }, 'add the bot to a server with this link');
  await client.login(token);
}
