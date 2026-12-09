// Sends each incoming interaction to its handler: slash commands to src/commands, and buttons,
// selects and forms to the handler for their customId area.
import type { Interaction } from 'discord.js';

import { notImplemented } from '../shared/notImplemented.js';

export async function handleInteraction(_interaction: Interaction): Promise<void> {
  notImplemented('handleInteraction (#2, #18)');
}
