import type {
  ChatInputCommandInteraction,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';

/** A slash command: its definition for Discord and the handler that runs when it is used. */
export interface SlashCommand {
  readonly name: string;
  /** The JSON Discord registers (#17). */
  definition(): RESTPostAPIChatInputApplicationCommandsJSONBody;
  execute(interaction: ChatInputCommandInteraction): Promise<void>;
}
