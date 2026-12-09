import { notImplementedAsync } from '../shared/not-implemented.js';
import { libraryCommand } from './library.js';
import type { SlashCommand } from './types.js';

/** Every slash command the bot offers. */
export const commands: readonly SlashCommand[] = [libraryCommand];

/** Registers `commands` with Discord, on one server when `guildId` is given, otherwise globally (#17). */
export function registerCommands(_options: {
  token: string;
  clientId: string;
  guildId?: string;
}): Promise<void> {
  return notImplementedAsync('registerCommands (#17)');
}
