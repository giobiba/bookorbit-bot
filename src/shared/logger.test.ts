import { describe, expect, it } from 'vitest';

import { withLogContext } from './log-context.js';
import { emailTag } from './log-scrub.js';
import type { Logger } from './logger.js';
import { createLogger, logger, logSettingsFromEnv, setLogDestination } from './logger.js';

const SECRET = 'test-hash-secret';

function capture(): { lines: Record<string, unknown>[]; log: Logger } {
  const lines: Record<string, unknown>[] = [];
  const log = createLogger({
    hashSecret: SECRET,
    knownSecrets: ['the-bot-token-value'],
    destination: { write: (line: string) => lines.push(JSON.parse(line) as Record<string, unknown>) },
  });
  return { lines, log };
}

describe('createLogger', () => {
  it('writes one JSON object per line with level, time and message', () => {
    const { lines, log } = capture();
    log.info({ bookId: 42 }, 'book fetched');
    expect(lines).toEqual([
      { level: 30, time: expect.any(Number) as number, bookId: 42, msg: 'book fetched' },
    ]);
  });

  it('masks secret fields by name, at any depth', () => {
    const { lines, log } = capture();
    log.info(
      { email: 'a@example.com', apiKey: 'whatever', user: { email: 'b@example.com', linkCode: '123456' } },
      'link code sent',
    );
    expect(lines[0]).toMatchObject({
      email: emailTag('a@example.com', SECRET),
      apiKey: '[apiKey]',
      user: { email: emailTag('b@example.com', SECRET), linkCode: '[linkCode]' },
    });
  });

  it('masks emails, keys and known secrets in messages and errors too', () => {
    const { lines, log } = capture();
    log.error({ err: new Error('no user a@example.com (key bo_abcdefgh123)') }, 'sent the-bot-token-value');
    const line = lines[0] as { msg: string; err: { message: string; stack: string } };
    expect(line.msg).toBe('sent [token]');
    expect(line.err.message).toBe(`no user ${emailTag('a@example.com', SECRET)} (key [apiKey])`);
    expect(line.err.stack).not.toContain('a@example.com');
  });

  it('adds the interaction context to every line written inside it, including after awaits', async () => {
    const { lines, log } = capture();
    const context = { interactionId: '7', userId: '100', guildId: '200', action: 'panel:browse' };
    await withLogContext(context, async () => {
      await Promise.resolve();
      log.info('inside');
    });
    log.info('outside');
    expect(lines[0]).toMatchObject(context);
    expect(lines[1]).not.toHaveProperty('interactionId');
  });

  it('respects the level', () => {
    const lines: string[] = [];
    const log = createLogger({ level: 'warn', destination: { write: (l: string) => lines.push(l) } });
    log.info('hidden');
    log.warn('shown');
    expect(lines).toHaveLength(1);
  });
});

describe('setLogDestination', () => {
  it('redirects the shared logger from the next line on', () => {
    const lines: string[] = [];
    setLogDestination({ write: (l: string) => lines.push(l) });
    logger.info('captured');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({ msg: 'captured' });
  });
});

describe('logSettingsFromEnv', () => {
  it('defaults to info and a random hash secret', () => {
    const a = logSettingsFromEnv({ LOG_PRETTY: 'false' });
    expect(a).toMatchObject({ level: 'info', pretty: false, knownSecrets: [] });
    expect(a.hashSecret).not.toBe(logSettingsFromEnv({ LOG_PRETTY: 'false' }).hashSecret);
  });

  it('reads the level, the hash secret and the secrets to mask', () => {
    expect(
      logSettingsFromEnv({
        LOG_LEVEL: 'DEBUG',
        LOG_PRETTY: 'true',
        LOG_HASH_SECRET: 's',
        DISCORD_BOT_TOKEN: 't',
        BOOKORBIT_API_KEY: 'k',
      }),
    ).toEqual({ level: 'debug', pretty: true, hashSecret: 's', knownSecrets: ['t', 'k'] });
  });

  it('rejects an unknown level', () => {
    expect(() => logSettingsFromEnv({ LOG_LEVEL: 'loud' })).toThrow(/LOG_LEVEL must be one of/);
  });
});
