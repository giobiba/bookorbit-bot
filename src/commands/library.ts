// /library: opens the member's private panel. Everything else happens through its buttons,
// selects and forms (decision log, #1). Panel: #2.
import {
  type ChatInputCommandInteraction,
  InteractionContextType,
  MessageFlags,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
  SlashCommandBuilder,
} from 'discord.js';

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
  // Stand-in until the real panel (#2): shows that the bot receives /library and answers privately.
  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    await interaction.reply({
      content:
        '**BookOrbit library** (placeholder)\nThe bot got your `/library` command. Search, Browse, Recently added, Request a book and My requests are coming soon.',
      flags: MessageFlags.Ephemeral,
    });
  },
};
