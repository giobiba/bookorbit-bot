// The panel's own button icons. Discord only draws an image on a button when it is a custom emoji, so the
// bot uploads assets/icons/*.png to its own application the first time it needs them.
import { readFile } from 'node:fs/promises';

import type { ApplicationEmojiManager } from 'discord.js';

export const ICON_NAMES = ['search', 'filter', 'clear'] as const;
export type IconName = (typeof ICON_NAMES)[number];

/** Emoji ids by icon. A button whose icon is missing falls back to text. */
export type Icons = Partial<Record<IconName, string>>;

/** The same place from src/panel and from dist/panel. */
const FOLDER = new URL('../../assets/icons/', import.meta.url);

/**
 * The icons' emoji ids, uploading the ones the application does not have yet. An emoji is found by its
 * name, so a redrawn icon needs the old emoji removed (or a new name) to be uploaded again.
 */
export async function loadIcons(emojis: ApplicationEmojiManager): Promise<Icons> {
  const uploaded = await emojis.fetch();
  const icons: Icons = {};
  for (const name of ICON_NAMES) {
    const emojiName = `bookorbit_${name}`;
    const emoji =
      uploaded.find((e) => e.name === emojiName) ??
      (await emojis.create({ name: emojiName, attachment: await readFile(new URL(`${name}.png`, FOLDER)) }));
    icons[name] = emoji.id;
  }
  return icons;
}
