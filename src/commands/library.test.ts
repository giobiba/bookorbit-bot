import { InteractionContextType } from 'discord.js';
import { describe, expect, it } from 'vitest';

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
