import { type ApplicationEmojiManager, Collection } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';

import { isRejectedIcon, loadIcons } from './icons.js';

describe('loadIcons', () => {
  it('uploads only the icons the application does not have', async () => {
    const create = vi.fn(({ name }: { name: string; attachment: Buffer }) =>
      Promise.resolve({ id: `new-${name}`, name }),
    );
    const emojis = {
      fetch: () => Promise.resolve(new Collection([['1', { id: '1', name: 'bookorbit_search' }]])),
      create,
    } as unknown as ApplicationEmojiManager;
    await expect(loadIcons(emojis)).resolves.toEqual({
      search: '1',
      filter: 'new-bookorbit_filter',
      clear: 'new-bookorbit_clear',
    });
    expect(create).toHaveBeenCalledTimes(2);
    // Each upload is a real PNG from assets/icons.
    for (const [{ attachment }] of create.mock.calls) {
      expect(attachment.subarray(1, 4).toString()).toBe('PNG');
    }
  });
});

describe('isRejectedIcon', () => {
  it('tells an unknown emoji from other errors', () => {
    expect(isRejectedIcon(new Error('components[0].emoji.id[BUTTON_COMPONENT_INVALID_EMOJI]'))).toBe(true);
    expect(isRejectedIcon(new Error('Unknown interaction'))).toBe(false);
  });
});
