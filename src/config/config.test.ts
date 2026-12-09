import { describe, expect, it } from 'vitest';

import type { Config, LoadConfigOptions } from './config.js';
import { ConfigError, DEFAULT_DATABASE_PATH, disabledFeatures, loadConfig } from './config.js';

const TOKEN = 'test-bot-token-value';
const KEY = 'bok_testkey123';

const MINIMAL = {
  DISCORD_BOT_TOKEN: TOKEN,
  DISCORD_CLIENT_ID: '123456789012345678',
  BOOKORBIT_URL: 'http://bookorbit:3000',
  BOOKORBIT_API_KEY: KEY,
};

const SMTP = {
  SMTP_HOST: 'localhost',
  SMTP_PORT: '1025',
  SMTP_SECURE: 'false',
  SMTP_FROM: 'BookOrbit Bot <bot@localhost>',
};

const OPTIONS: LoadConfigOptions = { stdoutIsTty: false, readFile: () => 'unused' };

function load(env: NodeJS.ProcessEnv, options: LoadConfigOptions = OPTIONS): Config {
  return loadConfig(env, options);
}

/** The problems loadConfig reports for `env`, or [] if it loads. */
function problems(env: NodeJS.ProcessEnv, options: LoadConfigOptions = OPTIONS): readonly string[] {
  try {
    load(env, options);
    return [];
  } catch (err) {
    if (err instanceof ConfigError) return err.problems;
    throw err;
  }
}

describe('loadConfig', () => {
  it('loads a minimal config with safe defaults', () => {
    const config = load(MINIMAL);
    expect(config).toMatchObject({
      discord: { token: TOKEN, clientId: '123456789012345678' },
      bookorbit: { url: 'http://bookorbit:3000', apiKey: KEY, safety: { readOnly: true, dryRun: false } },
      undoWindowMs: 3_600_000,
      databasePath: DEFAULT_DATABASE_PATH,
      log: { level: 'info', pretty: false, knownSecrets: [TOKEN, KEY] },
    });
    expect(config.smtp).toBeUndefined();
    expect(config.bookorbit.publicUrl).toBeUndefined();
    expect(config.discord.guildId).toBeUndefined();
    expect(config.log.hashSecret).not.toBe('');
  });

  it('reads every optional setting', () => {
    const config = load({
      ...MINIMAL,
      ...SMTP,
      SMTP_USER: 'bot',
      SMTP_PASSWORD: 'smtp-pass',
      DISCORD_GUILD_ID: '987654321098765432',
      BOOKORBIT_URL: 'http://bookorbit:3000/',
      BOOKORBIT_PUBLIC_URL: 'https://books.example.com/library/',
      BOOKORBIT_READ_ONLY: 'false',
      BOOKORBIT_DRY_RUN: 'yes',
      UNDO_WINDOW: '1h30m',
      DATABASE_PATH: '/app/data/bot.sqlite',
      LOG_LEVEL: 'DEBUG',
      LOG_PRETTY: 'true',
      LOG_HASH_SECRET: 'hash',
    });
    expect(config).toEqual({
      discord: { token: TOKEN, clientId: '123456789012345678', guildId: '987654321098765432' },
      bookorbit: {
        url: 'http://bookorbit:3000',
        publicUrl: 'https://books.example.com/library',
        apiKey: KEY,
        safety: { readOnly: false, dryRun: true },
      },
      smtp: {
        host: 'localhost',
        port: 1025,
        secure: false,
        from: 'BookOrbit Bot <bot@localhost>',
        auth: { user: 'bot', password: 'smtp-pass' },
      },
      undoWindowMs: 90 * 60_000,
      databasePath: '/app/data/bot.sqlite',
      log: {
        level: 'debug',
        pretty: true,
        hashSecret: 'hash',
        knownSecrets: [TOKEN, KEY, 'smtp-pass', 'hash'],
      },
    });
  });

  it('defaults LOG_PRETTY to whether stdout is a terminal', () => {
    expect(load(MINIMAL, { stdoutIsTty: true }).log.pretty).toBe(true);
    expect(loadConfig(MINIMAL).log.pretty).toBe((process.stdout.isTTY as boolean | undefined) === true);
  });

  it('returns a frozen config', () => {
    const config = load(MINIMAL);
    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(config.bookorbit.safety)).toBe(true);
  });

  it('treats blank values as unset', () => {
    expect(load({ ...MINIMAL, DISCORD_GUILD_ID: '', UNDO_WINDOW: '  ' }).undoWindowMs).toBe(3_600_000);
  });

  it('reports every problem at once', () => {
    expect(problems({ BOOKORBIT_URL: 'localhost:3000', UNDO_WINDOW: '8d' })).toEqual([
      'DISCORD_BOT_TOKEN: required',
      'DISCORD_CLIENT_ID: required',
      'BOOKORBIT_URL: must be an http(s) URL with no query or user:password, such as http://bookorbit:3000, got "localhost:3000"',
      'BOOKORBIT_API_KEY: required',
      'UNDO_WINDOW: must be a duration from 1m to 7d, such as 30m, 1h or 2d, got "8d"',
    ]);
  });

  it('formats the problems as one message', () => {
    expect(() => load({})).toThrow(
      /^Config is invalid \(4 problems\)\..*\n {2}- DISCORD_BOT_TOKEN: required\n/,
    );
  });

  it.each([
    ['DISCORD_CLIENT_ID', 'abc'],
    ['DISCORD_GUILD_ID', '12'],
    ['BOOKORBIT_PUBLIC_URL', 'ftp://books.example.com'],
    ['BOOKORBIT_READ_ONLY', 'maybe'],
    ['UNDO_WINDOW', '30s'],
    ['LOG_LEVEL', 'loud'],
    ['LOG_PRETTY', 'sometimes'],
  ])('rejects a bad %s', (name, value) => {
    expect(problems({ ...MINIMAL, [name]: value })).toEqual([
      expect.stringMatching(new RegExp(`^${name}: must be`)),
    ]);
  });

  it('rejects placeholders left from .env.example', () => {
    expect(
      problems({ ...MINIMAL, DISCORD_BOT_TOKEN: '<real bot token>', BOOKORBIT_API_KEY: '<bok_... key>' }),
    ).toEqual([
      'DISCORD_BOT_TOKEN: still the placeholder from .env.example',
      'BOOKORBIT_API_KEY: still the placeholder from .env.example',
    ]);
  });

  it('only takes the .env.example placeholder shape as a placeholder', () => {
    const config = load({ ...MINIMAL, ...SMTP, SMTP_FROM: '<bot@example.com>', BOOKORBIT_API_KEY: '<key>' });
    expect(config.smtp?.from).toBe('<bot@example.com>');
    expect(config.bookorbit.apiKey).toBe('<key>');
  });

  it('keeps spaces that are part of a secret, and trims other values', () => {
    const config = load({
      ...MINIMAL,
      ...SMTP,
      SMTP_HOST: ' localhost ',
      SMTP_USER: 'bot',
      SMTP_PASSWORD: ' pass ',
    });
    expect(config.smtp).toMatchObject({ host: 'localhost', auth: { user: 'bot', password: ' pass ' } });
  });

  it.each(['1e3', '0x1d1', '25.0', '0', '65536'])('rejects SMTP_PORT=%s', (value) => {
    expect(problems({ ...MINIMAL, ...SMTP, SMTP_PORT: value })).toEqual([
      expect.stringMatching(/^SMTP_PORT: must be a port number/),
    ]);
  });

  it.each(['http://bookorbit:3000/?x=1', 'http://bookorbit:3000/#top', 'http://bot:pw@bookorbit:3000'])(
    'rejects BOOKORBIT_URL=%s',
    (value) => {
      expect(problems({ ...MINIMAL, BOOKORBIT_URL: value })).toEqual([
        expect.stringMatching(/^BOOKORBIT_URL: must be an http\(s\) URL/),
      ]);
    },
  );

  it('hides user:password when it echoes a URL', () => {
    const [problem] = problems({ ...MINIMAL, BOOKORBIT_URL: 'http://bot:hunter2@bookorbit:3000' });
    expect(problem).toContain('got "http://***@bookorbit:3000"');
    expect(problem).not.toContain('hunter2');
  });

  it('masks a configured LOG_HASH_SECRET in logs, but not a random one', () => {
    expect(load({ ...MINIMAL, LOG_HASH_SECRET: 'hash' }).log.knownSecrets).toEqual([TOKEN, KEY, 'hash']);
    expect(load(MINIMAL).log.knownSecrets).toEqual([TOKEN, KEY]);
  });

  it('never echoes a secret value', () => {
    const all = problems({
      ...MINIMAL,
      ...SMTP,
      SMTP_PASSWORD: 'smtp-pass',
      LOG_HASH_SECRET_FILE: '/run/secrets/hash',
      LOG_HASH_SECRET: 'hash-secret',
    }).join('\n');
    expect(all).toContain('SMTP_USER / SMTP_PASSWORD: set both or neither');
    expect(all).toContain('LOG_HASH_SECRET: set LOG_HASH_SECRET or LOG_HASH_SECRET_FILE, not both');
    expect(all).not.toMatch(/smtp-pass|hash-secret/);
  });

  it('keeps the undo window between 1 minute and 7 days', () => {
    expect(load({ ...MINIMAL, UNDO_WINDOW: '1m' }).undoWindowMs).toBe(60_000);
    expect(load({ ...MINIMAL, UNDO_WINDOW: '7d' }).undoWindowMs).toBe(7 * 24 * 3_600_000);
    expect(problems({ ...MINIMAL, UNDO_WINDOW: '7d1m' })).toHaveLength(1);
  });
});

describe('secrets from files', () => {
  const files: Partial<Record<string, string>> = {
    '/run/secrets/token': `${TOKEN}\n`,
    '/run/secrets/empty': '\n',
    '/run/secrets/spaced': ' pass \r\n',
  };
  const readFile = (path: string): string => {
    const content = files[path];
    if (content === undefined) throw new Error(`ENOENT: ${path}`);
    return content;
  };
  const withFiles: LoadConfigOptions = { ...OPTIONS, readFile };
  const { DISCORD_BOT_TOKEN: _token, ...noToken } = MINIMAL;

  it('reads NAME_FILE and trims the trailing newline', () => {
    const config = load({ ...noToken, DISCORD_BOT_TOKEN_FILE: '/run/secrets/token' }, withFiles);
    expect(config.discord.token).toBe(TOKEN);
  });

  it('keeps spaces in a file secret, dropping only the trailing newline', () => {
    const env = { ...MINIMAL, ...SMTP, SMTP_USER: 'bot', SMTP_PASSWORD_FILE: '/run/secrets/spaced' };
    expect(load(env, withFiles).smtp?.auth?.password).toBe(' pass ');
  });

  it('refuses both NAME and NAME_FILE', () => {
    expect(problems({ ...MINIMAL, DISCORD_BOT_TOKEN_FILE: '/run/secrets/token' }, withFiles)).toEqual([
      'DISCORD_BOT_TOKEN: set DISCORD_BOT_TOKEN or DISCORD_BOT_TOKEN_FILE, not both',
    ]);
  });

  it('names the path of a missing or empty file, once', () => {
    expect(problems({ ...noToken, DISCORD_BOT_TOKEN_FILE: '/run/secrets/nope' }, withFiles)).toEqual([
      'DISCORD_BOT_TOKEN: cannot read DISCORD_BOT_TOKEN_FILE (/run/secrets/nope)',
    ]);
    expect(problems({ ...noToken, DISCORD_BOT_TOKEN_FILE: '/run/secrets/empty' }, withFiles)).toEqual([
      'DISCORD_BOT_TOKEN: DISCORD_BOT_TOKEN_FILE (/run/secrets/empty) is empty',
    ]);
  });

  it('only allows files for secrets', () => {
    expect(
      problems({ ...MINIMAL, DISCORD_CLIENT_ID: undefined, DISCORD_CLIENT_ID_FILE: '/x' }, withFiles),
    ).toEqual(['DISCORD_CLIENT_ID: required']);
  });
});

describe('SMTP', () => {
  it('is optional as a whole', () => {
    expect(load(MINIMAL).smtp).toBeUndefined();
    expect(load({ ...MINIMAL, ...SMTP }).smtp).toEqual({
      host: 'localhost',
      port: 1025,
      secure: false,
      from: 'BookOrbit Bot <bot@localhost>',
    });
  });

  it('needs the whole group once any SMTP_ setting is set', () => {
    expect(problems({ ...MINIMAL, SMTP_HOST: 'mail.example.com' })).toEqual([
      'SMTP_PORT: required when any SMTP_ setting is set',
      'SMTP_SECURE: required when any SMTP_ setting is set',
      'SMTP_FROM: required when any SMTP_ setting is set',
    ]);
    expect(
      problems({ ...MINIMAL, SMTP_PASSWORD_FILE: '/run/secrets/smtp' }, { readFile: () => 'pw' }),
    ).toContain('SMTP_HOST: required when any SMTP_ setting is set');
  });

  it('checks the sender address', () => {
    expect(problems({ ...MINIMAL, ...SMTP, SMTP_FROM: 'BookOrbit Bot' })).toEqual([
      expect.stringMatching(/^SMTP_FROM: must be an address/),
    ]);
  });

  it.each([
    ['465', 'false', 'port 465 uses TLS from the start, so SMTP_SECURE must be true'],
    ['587', 'true', 'port 587 uses STARTTLS, so SMTP_SECURE must be false'],
    ['25', 'true', 'port 25 uses STARTTLS, so SMTP_SECURE must be false'],
  ])('rejects port %s with SMTP_SECURE=%s', (port, secure, problem) => {
    expect(problems({ ...MINIMAL, ...SMTP, SMTP_PORT: port, SMTP_SECURE: secure })).toEqual([
      `SMTP_PORT / SMTP_SECURE: ${problem}`,
    ]);
  });

  it.each([
    ['465', 'true'],
    ['587', 'false'],
    ['2525', 'true'],
    ['1025', 'false'],
  ])('accepts port %s with SMTP_SECURE=%s', (port, secure) => {
    expect(problems({ ...MINIMAL, ...SMTP, SMTP_PORT: port, SMTP_SECURE: secure })).toEqual([]);
  });

  it('skips cross-field rules over a variable that already failed', () => {
    expect(
      problems({ ...MINIMAL, ...SMTP, SMTP_PORT: 'abc', SMTP_SECURE: 'true', SMTP_USER: 'bot' }),
    ).toEqual([
      'SMTP_PORT: must be a port number (1 to 65535), got "abc"',
      'SMTP_USER / SMTP_PASSWORD: set both or neither',
    ]);
    expect(problems({ ...MINIMAL, ...SMTP, SMTP_USER: 'bot', SMTP_PASSWORD: '<smtp password>' })).toEqual([
      'SMTP_PASSWORD: still the placeholder from .env.example',
    ]);
  });
});

describe('disabledFeatures', () => {
  it('lists what is off without SMTP and a public URL', () => {
    expect(disabledFeatures(load(MINIMAL))).toEqual([
      'SMTP not set: email linking is off, admins link members by hand',
      'BOOKORBIT_PUBLIC_URL not set: links to BookOrbit are hidden',
    ]);
    expect(
      disabledFeatures(load({ ...MINIMAL, ...SMTP, BOOKORBIT_PUBLIC_URL: 'https://books.example.com' })),
    ).toEqual([]);
  });
});
