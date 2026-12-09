// Makes sure nothing fails silently (#20): crashes and Discord connection problems are logged.
// main() calls both once at startup.
import type { Client } from 'discord.js';
import { Events } from 'discord.js';

import type { Logger } from './logger.js';

/** Logs an uncaught error or unhandled rejection as fatal, then exits so Docker restarts the bot. */
export function installCrashHandlers(
  log: Logger,
  exit: (code: number) => void = (code) => process.exit(code),
): void {
  process.on('uncaughtException', (err) => {
    log.fatal({ err }, 'uncaught exception');
    exit(1);
  });
  process.on('unhandledRejection', (reason) => {
    log.fatal({ err: reason }, 'unhandled rejection');
    exit(1);
  });
}

/** Logs the Discord client's errors, warnings and reconnects. discord.js reconnects by itself. */
export function watchDiscordClient(client: Client, log: Logger): void {
  client.on(Events.Error, (err) => {
    log.error({ err }, 'discord client error');
  });
  client.on(Events.Warn, (message) => {
    log.warn({ detail: message }, 'discord client warning');
  });
  client.on(Events.ShardDisconnect, (event, shardId) => {
    log.warn({ shardId, closeCode: event.code }, 'discord disconnected');
  });
  client.on(Events.ShardReconnecting, (shardId) => {
    log.info({ shardId }, 'discord reconnecting');
  });
  client.on(Events.ShardResume, (shardId) => {
    log.info({ shardId }, 'discord connection resumed');
  });
}
