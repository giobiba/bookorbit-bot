// /library: opens the member's private panel. Everything else happens through its buttons,
// selects and forms (decision log, #1). The panel itself is in src/panel.
import {
  type ChatInputCommandInteraction,
  InteractionContextType,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
  SlashCommandBuilder,
} from 'discord.js';

import type { AppContext, SlashCommand } from './types.js';

export const libraryCommand: SlashCommand = {
  name: 'library',
  definition(): RESTPostAPIChatInputApplicationCommandsJSONBody {
    return new SlashCommandBuilder()
      .setName('library')
      .setDescription('Open your private library panel')
      .setContexts(InteractionContextType.Guild)
      .toJSON();
  },
  execute(interaction: ChatInputCommandInteraction, context: AppContext): Promise<void> {
    return context.panel.open(interaction);
  },
};
