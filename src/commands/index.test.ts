import { type REST, Routes } from 'discord.js';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { clearGuildCommands, commands, registerCommands } from './index.js';

type Put = REST['put'];

function fakeRest(): { put: Mock<Put> } {
  return { put: vi.fn<Put>().mockResolvedValue([]) };
}

describe('registerCommands', () => {
  const clientId = '123456789012345678';

  it('registers every command globally by default, so every server gets them', async () => {
    const rest = fakeRest();
    await registerCommands({ token: 't', clientId, rest });

    expect(rest.put).toHaveBeenCalledExactlyOnceWith(Routes.applicationCommands(clientId), {
      body: commands.map((c) => c.definition()),
    });
  });

  it('registers on one server only when a guild id is given', async () => {
    const rest = fakeRest();
    const guildId = '876543210987654321';
    await registerCommands({ token: 't', clientId, guildId, rest });

    expect(rest.put).toHaveBeenCalledExactlyOnceWith(Routes.applicationGuildCommands(clientId, guildId), {
      body: commands.map((c) => c.definition()),
    });
  });

  it('lets a Discord failure reach the caller', async () => {
    const rest = { put: vi.fn<Put>().mockRejectedValue(new Error('401: Unauthorized')) };
    await expect(registerCommands({ token: 't', clientId, rest })).rejects.toThrow('401');
  });
});

describe('clearGuildCommands', () => {
  it('empties the commands of every given server and leaves the global ones alone', async () => {
    const rest = fakeRest();
    await clearGuildCommands({ token: 't', clientId: '123456789012345678', guildIds: ['1', '2'], rest });

    expect(rest.put.mock.calls).toEqual([
      [Routes.applicationGuildCommands('123456789012345678', '1'), { body: [] }],
      [Routes.applicationGuildCommands('123456789012345678', '2'), { body: [] }],
    ]);
  });

  it('does nothing when the bot is on no server', async () => {
    const rest = fakeRest();
    await clearGuildCommands({ token: 't', clientId: '123456789012345678', guildIds: [], rest });
    expect(rest.put).not.toHaveBeenCalled();
  });
});
