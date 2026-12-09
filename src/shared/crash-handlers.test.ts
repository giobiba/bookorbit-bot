import { EventEmitter } from 'node:events';

import type { Client } from 'discord.js';
import { describe, expect, it } from 'vitest';

import { watchDiscordClient } from './crash-handlers.js';
import { createLogger } from './logger.js';

describe('watchDiscordClient', () => {
  it('logs client errors, warnings and reconnects', () => {
    const lines: Record<string, unknown>[] = [];
    const log = createLogger({
      destination: { write: (l: string) => lines.push(JSON.parse(l) as Record<string, unknown>) },
    });
    const client = new EventEmitter();
    watchDiscordClient(client as unknown as Client, log);
    client.emit('error', new Error('socket hang up'));
    client.emit('warn', 'rate limited');
    client.emit('shardDisconnect', { code: 4000 }, 0);
    client.emit('shardReconnecting', 0);
    expect(lines.map((l) => [l.level, l.msg])).toEqual([
      [50, 'discord client error'],
      [40, 'discord client warning'],
      [40, 'discord disconnected'],
      [30, 'discord reconnecting'],
    ]);
  });
});
