// Keeps a message from being clicked while its next screen loads. Every click or form that waits on
// something (BookOrbit, storage) before it can draw the next screen goes through loadInPlace, or, when it
// shows a loading screen of its own, passes that screen through disableAll.
import {
  type APIMessageTopLevelComponent,
  ButtonStyle,
  ComponentType,
  type Message,
  type MessageEditOptions,
  MessageFlags,
} from 'discord.js';

import { logger } from '../shared/logger.js';

/** What loadInPlace needs of an interaction on a message: a button, a dropdown or a form opened from one. */
export interface InPlaceInteraction {
  message: Message | null;
  deferUpdate(): Promise<unknown>;
  update(message: MessageEditOptions): Promise<unknown>;
  editReply(message: MessageEditOptions): Promise<unknown>;
}

/**
 * Disables the message's buttons and dropdowns, waits for `load`, and shows what it returns. Nothing is
 * shown when it returns undefined (a newer click owns the message). When it fails, what was on screen is
 * unlocked again and the error passed on, so the member hears about it and can retry. `holds` says whether
 * this interaction still owns the message; when it does not, the newer screen is left alone.
 */
export async function loadInPlace(
  interaction: InPlaceInteraction,
  load: () => Promise<MessageEditOptions | undefined>,
  holds: () => boolean,
): Promise<void> {
  const before = snapshot(interaction.message);
  if (before.length === 0) await interaction.deferUpdate();
  else await interaction.update({ components: disableAll(before), flags: MessageFlags.IsComponentsV2 });
  try {
    const next = await load();
    if (next !== undefined) await interaction.editReply(next);
  } catch (err) {
    if (before.length > 0 && holds()) await unlock(interaction, before);
    throw err;
  }
}

/** Puts back what was on screen. A failure here is only logged: the member hears about the first one. */
async function unlock(
  interaction: InPlaceInteraction,
  components: APIMessageTopLevelComponent[],
): Promise<void> {
  try {
    await interaction.editReply({ components, flags: MessageFlags.IsComponentsV2 });
  } catch (err) {
    logger.warn({ err }, 'could not unlock a message');
  }
}

/** The message's components as they are now, ready to be sent again. */
function snapshot(message: Message | null | undefined): APIMessageTopLevelComponent[] {
  return (message?.components ?? []).map((c) => rewrite(c.toJSON(), false) as APIMessageTopLevelComponent);
}

/** A copy with every button and dropdown disabled. Link buttons stay, as they never reach the bot. */
export function disableAll(components: APIMessageTopLevelComponent[]): APIMessageTopLevelComponent[] {
  return components.map((c) => rewrite(c, true) as APIMessageTopLevelComponent);
}

/** A copy of a component tree that Discord will take back, with its controls disabled when `lock` is set. */
function rewrite(value: unknown, lock: boolean): unknown {
  if (Array.isArray(value)) return value.map((child) => rewrite(child, lock));
  if (typeof value !== 'object' || value === null) return value;
  const node: Record<string, unknown> = Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, rewrite(child, lock)]),
  );
  // A received thumbnail carries details Discord won't take back; its address is enough.
  if (node.type === ComponentType.Thumbnail) node.media = { url: (node.media as { url: string }).url };
  const clickable =
    (node.type === ComponentType.Button && node.style !== ButtonStyle.Link) ||
    node.type === ComponentType.StringSelect;
  if (lock && clickable) node.disabled = true;
  return node;
}
