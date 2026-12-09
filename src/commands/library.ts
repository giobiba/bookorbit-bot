// /library: opens the member's private panel. Everything else happens through its buttons,
// selects and forms (decision log, #1). Panel: #2.
import type {
  ChatInputCommandInteraction,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';

import { notImplemented, notImplementedAsync } from '../shared/not-implemented.js';
import type { SlashCommand } from './types.js';

export const libraryCommand: SlashCommand = {
  name: 'library',
  definition(): RESTPostAPIChatInputApplicationCommandsJSONBody {
    notImplemented('libraryCommand.definition (#2, #17)');
  },
  execute(_interaction: ChatInputCommandInteraction): Promise<void> {
    return notImplementedAsync('libraryCommand.execute (#2)');
  },
};
