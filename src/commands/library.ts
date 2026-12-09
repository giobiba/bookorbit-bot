// /library: opens the member's private panel. Everything else happens through its buttons,
// selects and forms (decision log, #1). Panel: #2.
import type {
  ChatInputCommandInteraction,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';

import { notImplemented } from '../shared/notImplemented.js';
import type { SlashCommand } from './types.js';

export const libraryCommand: SlashCommand = {
  name: 'library',
  definition(): RESTPostAPIChatInputApplicationCommandsJSONBody {
    notImplemented('libraryCommand.definition (#2, #17)');
  },
  async execute(_interaction: ChatInputCommandInteraction): Promise<void> {
    notImplemented('libraryCommand.execute (#2)');
  },
};
