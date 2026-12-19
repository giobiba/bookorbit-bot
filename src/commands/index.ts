import { REST, Routes } from 'discord.js';

import { libraryCommand } from './library.js';
import type { SlashCommand } from './types.js';

/** Every slash command the bot offers. */
export const commands: readonly SlashCommand[] = [libraryCommand];

export interface RegisterCommandsOptions {
  token: string;
  clientId: string;
  /** Register on this server only; leave out to register globally. */
  guildId?: string;
  /** Lets tests replace Discord's HTTP client. */
  rest?: Pick<REST, 'put'>;
}

/** Registers `commands` with Discord, on one server when `guildId` is given, otherwise globally. */
export async function registerCommands(options: RegisterCommandsOptions): Promise<void> {
  const { token, clientId, guildId } = options;
  const rest = options.rest ?? new REST().setToken(token);
  const route =
    guildId === undefined
      ? Routes.applicationCommands(clientId)
      : Routes.applicationGuildCommands(clientId, guildId);
  await rest.put(route, { body: commands.map((command) => command.definition()) });
}
