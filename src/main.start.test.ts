import { EventEmitter } from 'node:events';

import { Events } from 'discord.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
const registerCommands = vi.fn<(options: Record<string, unknown>) => Promise<void>>();
const clearGuildCommands = vi.fn<(options: Record<string, unknown>) => Promise<void>>();
let login: (token: string) => Promise<string>;
let client: EventEmitter | undefined;
const remember = (emitter: EventEmitter): void => {
  client = emitter;
};

vi.mock('./commands/index.js', () => ({
  registerCommands: (options: Record<string, unknown>) => registerCommands(options),
  clearGuildCommands: (options: Record<string, unknown>) => clearGuildCommands(options),
}));
vi.mock('./shared/crash-handlers.js', () => ({ installCrashHandlers: vi.fn(), watchDiscordClient: vi.fn() }));
vi.mock('discord.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Client: class extends EventEmitter {
    constructor() {
      super();
      remember(this);
    }
    login(token: string): Promise<string> {
      return login(token);
    }
  },
}));

const { main } = await import('./main.js');

const ENV = {
  DISCORD_BOT_TOKEN: 'test-bot-token-value',
  DISCORD_CLIENT_ID: '123456789012345678',
  BOOKORBIT_URL: 'http://bookorbit:3000',
  BOOKORBIT_API_KEY: 'bok_testkey123',
};

/** A ready client whose icons are all uploaded already. */
const READY = {
  user: { tag: 'bot#0' },
  guilds: { cache: new Map([['1', {}]]) },
  application: {
    emojis: {
      fetch: () =>
        Promise.resolve(['search', 'filter', 'clear'].map((n) => ({ id: n, name: `bookorbit_${n}` }))),
    },
  },
};

beforeEach(() => {
  calls.length = 0;
  client = undefined;
  registerCommands.mockReset().mockImplementation(() => {
    calls.push('register');
    return Promise.resolve();
  });
  clearGuildCommands.mockReset().mockResolvedValue(undefined);
  login = () => {
    calls.push('login');
    return Promise.resolve('ok');
  };
});

describe('main startup', () => {
  it('registers commands before logging in', async () => {
    await main(ENV);
    expect(calls).toEqual(['register', 'login']);
  });

  it('passes the server id on only when DISCORD_GUILD_ID is set', async () => {
    await main(ENV);
    expect(registerCommands.mock.calls[0]?.[0]).not.toHaveProperty('guildId');

    await main({ ...ENV, DISCORD_GUILD_ID: '876543210987654321' });
    expect(registerCommands.mock.calls[1]?.[0]).toMatchObject({ guildId: '876543210987654321' });
  });

  it('does not log in when registering fails', async () => {
    registerCommands.mockRejectedValue(new Error('401: Unauthorized'));
    await expect(main(ENV)).rejects.toThrow('401');
    expect(calls).not.toContain('login');
  });

  it('clears per-server commands once ready when registering globally', async () => {
    await main(ENV);
    client?.emit(Events.ClientReady, READY);
    expect(clearGuildCommands).toHaveBeenCalledWith(expect.objectContaining({ guildIds: ['1'] }));
  });

  it('leaves per-server commands alone when registering on one server', async () => {
    await main({ ...ENV, DISCORD_GUILD_ID: '876543210987654321' });
    client?.emit(Events.ClientReady, READY);
    expect(clearGuildCommands).not.toHaveBeenCalled();
  });
});
