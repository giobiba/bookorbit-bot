// Starts the bot: loads config, opens storage, logs the Discord client in and routes interactions.
import { disabledFeatures, loadConfig } from './config/config.js';
import { installCrashHandlers } from './shared/crash-handlers.js';
import { formatDuration } from './shared/duration.js';
import { configureLogger, logger } from './shared/logger.js';
import { notImplementedAsync } from './shared/not-implemented.js';

/** Rejects with a ConfigError, before anything starts, when the environment is invalid. */
export async function main(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const config = loadConfig(env);
  installCrashHandlers(logger);
  configureLogger(config.log);

  const { readOnly, dryRun } = config.bookorbit.safety;
  logger.info({ readOnly, dryRun, undoWindow: formatDuration(config.undoWindowMs) }, 'config loaded');
  for (const note of disabledFeatures(config)) logger.warn(note);

  // Storage: #19. Command registration and Discord login, then watchDiscordClient(client, logger): #17.
  await notImplementedAsync('main (#17, #19)');
}
