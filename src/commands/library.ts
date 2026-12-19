// /library: opens the member's private panel. Everything else happens through its buttons,
// selects and forms (decision log, #1). Panel: #2.
import {
  type ChatInputCommandInteraction,
  InteractionContextType,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
  SlashCommandBuilder,
} from 'discord.js';

import { notImplementedAsync } from '../shared/not-implemented.js';
import type { SlashCommand } from './types.js';

export const libraryCommand: SlashCommand = {
  name: 'library',
  definition(): RESTPostAPIChatInputApplicationCommandsJSONBody {
    return new SlashCommandBuilder()
      .setName('library')
      .setDescription('Open your private library panel')
      .setContexts(InteractionContextType.Guild)
      .toJSON();
  },
  execute(_interaction: ChatInputCommandInteraction): Promise<void> {
    return notImplementedAsync('libraryCommand.execute (#2)');
  },
};
