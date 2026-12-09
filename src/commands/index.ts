import { notImplemented } from '../shared/notImplemented.js';
import { libraryCommand } from './library.js';
import type { SlashCommand } from './types.js';

/** Every slash command the bot offers. */
export const commands: readonly SlashCommand[] = [libraryCommand];

/** Registers `commands` with Discord, on one server when `guildId` is given, otherwise globally (#17). */
export async function registerCommands(_options: {
  token: string;
  clientId: string;
  guildId?: string;
}): Promise<void> {
  notImplemented('registerCommands (#17)');
}
