import type {
  ChatInputCommandInteraction,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';

import type { Panel } from '../panel/panel.js';

/** What handlers need to do their work; built once at startup (main.ts), faked in tests. */
export interface AppContext {
  panel: Panel;
}

/** A slash command: its definition for Discord and the handler that runs when it is used. */
export interface SlashCommand {
  readonly name: string;
  /** The JSON Discord registers. */
  definition(): RESTPostAPIChatInputApplicationCommandsJSONBody;
  execute(interaction: ChatInputCommandInteraction, context: AppContext): Promise<void>;
}
