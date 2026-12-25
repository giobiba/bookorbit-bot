import { InteractionContextType } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';

import type { Panel } from '../panel/panel.js';
import { fakeSlashCommand } from '../testing/fake-interactions.js';
import { libraryCommand } from './library.js';

describe('libraryCommand.definition', () => {
  const definition = libraryCommand.definition();

  it('is the /library command with a description Discord accepts', () => {
    expect(definition.name).toBe('library');
    expect(definition.description.length).toBeGreaterThan(0);
    expect(definition.description.length).toBeLessThanOrEqual(100);
  });

  it('works only inside a server, never in direct messages', () => {
    expect(definition.contexts).toEqual([InteractionContextType.Guild]);
  });
});

describe('libraryCommand.execute', () => {
  it('opens the panel', async () => {
    const open = vi.fn().mockResolvedValue(undefined);
    const panel: Panel = { open, handle: vi.fn(), submit: vi.fn() };
    const command = fakeSlashCommand({ commandName: 'library' });
    await libraryCommand.execute(command.interaction, { panel });
    expect(open).toHaveBeenCalledExactlyOnceWith(command.interaction);
  });
});
