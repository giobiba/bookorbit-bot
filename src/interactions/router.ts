// Sends each incoming interaction to its handler: slash commands to src/commands, and buttons,
// selects and forms to the handler for their customId area.
import type { Interaction } from 'discord.js';

import { notImplementedAsync } from '../shared/not-implemented.js';

export function handleInteraction(_interaction: Interaction): Promise<void> {
  return notImplementedAsync('handleInteraction (#2, #18)');
}
