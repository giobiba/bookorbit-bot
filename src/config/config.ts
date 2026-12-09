// The bot's settings, read from the environment and checked once at startup (#15).
//
// loadConfig reads nothing by itself: main() passes it process.env and hands each part of the result
// to whoever needs it. Every problem is collected and thrown together as one ConfigError, so a bad
// setup is fixed in one go. Checks run in two passes: each variable on its own first, then the rules
// that tie variables together, and a rule only runs when every variable it reads passed. Secret
// values are never echoed in a problem, and secrets can come from files (DISCORD_BOT_TOKEN_FILE=…),
// as with Docker secrets. The variables are listed in .env.example and the README.
import { readFileSync } from 'node:fs';

import { z } from 'zod';

import type { SafetyOptions } from '../bookorbit/safety.js';
import { parseDuration } from '../shared/duration.js';
import { randomHashSecret } from '../shared/log-scrub.js';
import type { LogLevel, LogSettings } from '../shared/logger.js';
import { LOG_LEVELS } from '../shared/logger.js';
import { parseFlag } from '../shared/parse-flag.js';

/** Allowed Undo windows, for UNDO_WINDOW and the per-server setting alike. */
export const UNDO_WINDOW_LIMITS = { minMs: 60_000, maxMs: 7 * 24 * 3_600_000 } as const;
export const DEFAULT_UNDO_WINDOW_MS = 3_600_000;
export const DEFAULT_DATABASE_PATH = './data/bookorbit-bot.sqlite';

/** Variables that hold secrets: never echoed, and each may be read from a file named by NAME_FILE. */
export const SECRET_VARS = [
  'DISCORD_BOT_TOKEN',
  'BOOKORBIT_API_KEY',
  'SMTP_PASSWORD',
  'LOG_HASH_SECRET',
] as const;

const SMTP_VARS = [
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_SECURE',
  'SMTP_FROM',
  'SMTP_USER',
  'SMTP_PASSWORD',
] as const;

/** Ports whose TLS mode is fixed by convention: 465 is implicit TLS, 25 and 587 upgrade with STARTTLS. */
const IMPLICIT_TLS_PORTS = new Set([465]);
const STARTTLS_PORTS = new Set([25, 587]);

export interface DiscordConfig {
  token: string;
  clientId: string;
  /** Register slash commands on this server only. */
  guildId?: string;
}

export interface BookOrbitConfig {
  /** Where the bot calls the API, such as http://bookorbit:3000. No trailing slash. */
  url: string;
  /** Where members open BookOrbit in a browser. Unset: the bot shows no links to BookOrbit. */
  publicUrl?: string;
  apiKey: string;
  safety: SafetyOptions;
}

export interface SmtpAuth {
  user: string;
  password: string;
}

export interface SmtpConfig {
  host: string;
  port: number;
  /** true: TLS from the start (port 465). false: plain, upgraded with STARTTLS when offered. */
  secure: boolean;
  auth?: SmtpAuth;
  /** Sender, such as "BookOrbit Bot <bot@example.com>". */
  from: string;
}

export interface Config {
  discord: DiscordConfig;
  bookorbit: BookOrbitConfig;
  /** Unset: no email linking; admins link members by hand (#11). */
  smtp?: SmtpConfig;
  /** How long removals are held before they reach BookOrbit, unless a server sets its own. */
  undoWindowMs: number;
  databasePath: string;
  log: LogSettings;
}

export interface LoadConfigOptions {
  /** Reads a NAME_FILE secret. Default: the file system. */
  readFile?: (path: string) => string;
  /** Default for LOG_PRETTY. Default: whether stdout is a terminal. */
  stdoutIsTty?: boolean;
}

export class ConfigError extends Error {
  constructor(readonly problems: readonly string[]) {
    const count = problems.length === 1 ? '1 problem' : `${problems.length} problems`;
    super(
      `Config is invalid (${count}). Check the bot's environment (.env.dev in dev):\n` +
        problems.map((p) => `  - ${p}`).join('\n'),
    );
    this.name = 'ConfigError';
  }
}

const isSecret = (name: string): boolean => (SECRET_VARS as readonly string[]).includes(name);

/**
 * The value, or undefined when unset or blank (an empty `NAME=` line in .env counts as unset). Trimmed,
 * except with `keepSpaces`: a secret may really start or end with a space.
 */
function clean(value: string | undefined, keepSpaces = false): string | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  return keepSpaces ? value : value.trim();
}

/** The placeholders in .env.example: words with spaces or "...", such as <real bot token>. */
const PLACEHOLDER = /^<[^<>@]*(?:\s|\.\.\.)[^<>@]*>$/;

/** Hides user:password in a URL before it is echoed. */
function hideUserinfo(value: string): string {
  return value.replace(/(\/\/)[^/@\s]*@/, '$1***@');
}

/** Reads variables and records every problem instead of stopping at the first. */
class EnvReader {
  readonly problems: string[] = [];
  readonly #failed = new Set<string>();
  readonly #raw = new Map<string, string | undefined>();

  constructor(
    private readonly env: NodeJS.ProcessEnv,
    private readonly readFile: (path: string) => string,
  ) {}

  fail(name: string, problem: string): void {
    this.#failed.add(name);
    this.problems.push(`${name}: ${problem}`);
  }

  failed(...names: string[]): boolean {
    return names.some((n) => this.#failed.has(n));
  }

  /** Whether the variable (or, for a secret, its NAME_FILE) is set at all, valid or not. */
  isSet(name: string): boolean {
    return (
      clean(this.env[name]) !== undefined || (isSecret(name) && clean(this.env[`${name}_FILE`]) !== undefined)
    );
  }

  /** The value, read from NAME_FILE where allowed. Undefined when unset or when it could not be read. */
  raw(name: string): string | undefined {
    if (!this.#raw.has(name)) this.#raw.set(name, this.#read(name));
    return this.#raw.get(name);
  }

  #read(name: string): string | undefined {
    const secret = isSecret(name);
    let value = clean(this.env[name], secret);
    const file = secret ? clean(this.env[`${name}_FILE`]) : undefined;
    if (file !== undefined) {
      if (value !== undefined) {
        this.fail(name, `set ${name} or ${name}_FILE, not both`);
        return undefined;
      }
      try {
        // Only the file's trailing newline goes: the rest is the secret as written.
        value = clean(this.readFile(file).replace(/(?:\r?\n)+$/, ''), true);
      } catch {
        this.fail(name, `cannot read ${name}_FILE (${file})`);
        return undefined;
      }
      if (value === undefined) {
        this.fail(name, `${name}_FILE (${file}) is empty`);
        return undefined;
      }
    }
    if (value !== undefined && PLACEHOLDER.test(value)) {
      this.fail(name, 'still the placeholder from .env.example');
      return undefined;
    }
    return value;
  }

  /** Checks the value against `schema`; `expected` finishes "must be …" when it fails. */
  optional<T>(name: string, schema: z.ZodType<T, string>, expected: string): T | undefined {
    const raw = this.raw(name);
    if (raw === undefined) return undefined;
    const result = schema.safeParse(raw);
    if (result.success) return result.data;
    this.fail(name, `must be ${expected}${isSecret(name) ? '' : `, got "${hideUserinfo(raw)}"`}`);
    return undefined;
  }

  required<T>(
    name: string,
    schema: z.ZodType<T, string>,
    expected: string,
    missing = 'required',
  ): T | undefined {
    if (this.raw(name) === undefined) {
      if (!this.failed(name)) this.fail(name, missing);
      return undefined;
    }
    return this.optional(name, schema, expected);
  }

  /** A true/false switch. With no fallback, it must be set. */
  flag(name: string, fallback: boolean | undefined, missing = 'required'): boolean | undefined {
    const raw = this.raw(name);
    if (raw === undefined) {
      if (fallback === undefined && !this.failed(name)) this.fail(name, missing);
      return fallback;
    }
    try {
      return parseFlag(raw, name, false);
    } catch {
      this.fail(name, `must be true or false, got "${raw}"`);
      return undefined;
    }
  }
}

const text = z.string().min(1);
const snowflake = z.string().regex(/^\d{17,20}$/);
// A base URL: paths are appended to it, so no query, fragment or user:password.
const httpUrl = z
  .url({ protocol: /^https?$/ })
  .refine((u) => {
    const { search, hash, username, password } = new URL(u);
    return search === '' && hash === '' && username === '' && password === '';
  })
  .transform((u) => u.replace(/\/+$/, ''));
// Digits only: Number() would also take 1e3 or 0x1d1.
const port = z.string().regex(/^\d+$/).pipe(z.coerce.number<string>().int().min(1).max(65_535));
const sender = z.string().regex(/[^\s@<>]+@[^\s@<>]+/);
const logLevel = z
  .string()
  .transform((v) => v.toLowerCase())
  .pipe(z.enum(LOG_LEVELS));
const undoWindow = z
  .string()
  .transform((v) => parseDuration(v))
  .pipe(z.number().min(UNDO_WINDOW_LIMITS.minMs).max(UNDO_WINDOW_LIMITS.maxMs));

function readSmtp(r: EnvReader): SmtpConfig | undefined {
  if (!SMTP_VARS.some((name) => r.isSet(name))) return undefined;

  const missing = 'required when any SMTP_ setting is set';
  const host = r.required('SMTP_HOST', text, 'a host name', missing);
  const smtpPort = r.required('SMTP_PORT', port, 'a port number (1 to 65535)', missing);
  const secure = r.flag('SMTP_SECURE', undefined, missing);
  const from = r.required(
    'SMTP_FROM',
    sender,
    'an address such as "BookOrbit Bot <bot@example.com>"',
    missing,
  );
  const user = r.optional('SMTP_USER', text, 'a user name');
  const password = r.optional('SMTP_PASSWORD', text, 'a password');

  // Second pass: rules that tie variables together, only over variables that passed on their own.
  if (!r.failed('SMTP_USER', 'SMTP_PASSWORD') && (user === undefined) !== (password === undefined)) {
    r.fail('SMTP_USER / SMTP_PASSWORD', 'set both or neither');
  }
  if (smtpPort !== undefined && secure !== undefined) {
    if (IMPLICIT_TLS_PORTS.has(smtpPort) && !secure) {
      r.fail(
        'SMTP_PORT / SMTP_SECURE',
        `port ${smtpPort} uses TLS from the start, so SMTP_SECURE must be true`,
      );
    }
    if (STARTTLS_PORTS.has(smtpPort) && secure) {
      r.fail('SMTP_PORT / SMTP_SECURE', `port ${smtpPort} uses STARTTLS, so SMTP_SECURE must be false`);
    }
  }

  if (host === undefined || smtpPort === undefined || secure === undefined || from === undefined)
    return undefined;
  const auth = user !== undefined && password !== undefined ? { user, password } : undefined;
  return { host, port: smtpPort, secure, from, ...(auth && { auth }) };
}

/** Reads and checks every setting. Throws a ConfigError listing every problem found. */
export function loadConfig(env: NodeJS.ProcessEnv, options: LoadConfigOptions = {}): Config {
  const r = new EnvReader(env, options.readFile ?? ((path) => readFileSync(path, 'utf8')));

  const token = r.required('DISCORD_BOT_TOKEN', text, 'a bot token');
  const clientId = r.required('DISCORD_CLIENT_ID', snowflake, 'a Discord application id (17 to 20 digits)');
  const guildId = r.optional('DISCORD_GUILD_ID', snowflake, 'a Discord server id (17 to 20 digits)');

  const url = r.required(
    'BOOKORBIT_URL',
    httpUrl,
    'an http(s) URL with no query or user:password, such as http://bookorbit:3000',
  );
  const publicUrl = r.optional(
    'BOOKORBIT_PUBLIC_URL',
    httpUrl,
    'an http(s) URL with no query or user:password, such as https://books.example.com',
  );
  const apiKey = r.required('BOOKORBIT_API_KEY', text, 'an API key');
  // Fail safe: read-only unless someone deliberately turns it off.
  const readOnly = r.flag('BOOKORBIT_READ_ONLY', true) ?? true;
  const dryRun = r.flag('BOOKORBIT_DRY_RUN', false) ?? false;

  const smtp = readSmtp(r);

  const undoWindowMs =
    r.optional('UNDO_WINDOW', undoWindow, 'a duration from 1m to 7d, such as 30m, 1h or 2d') ??
    DEFAULT_UNDO_WINDOW_MS;
  const databasePath = r.optional('DATABASE_PATH', text, 'a file path') ?? DEFAULT_DATABASE_PATH;

  const level: LogLevel = r.optional('LOG_LEVEL', logLevel, `one of ${LOG_LEVELS.join(', ')}`) ?? 'info';
  // Node types isTTY as boolean, but it is undefined when stdout is not a terminal.
  const stdoutIsTty = options.stdoutIsTty ?? (process.stdout.isTTY as boolean | undefined) === true;
  const pretty = r.flag('LOG_PRETTY', stdoutIsTty) ?? false;
  const configuredHashSecret = r.optional('LOG_HASH_SECRET', text, 'a secret');
  const hashSecret = configuredHashSecret ?? randomHashSecret();

  if (
    r.problems.length > 0 ||
    token === undefined ||
    clientId === undefined ||
    url === undefined ||
    apiKey === undefined
  ) {
    throw new ConfigError(r.problems);
  }

  const knownSecrets = [
    token,
    apiKey,
    ...(smtp?.auth ? [smtp.auth.password] : []),
    ...(configuredHashSecret !== undefined ? [configuredHashSecret] : []),
  ];
  return deepFreeze({
    discord: { token, clientId, ...(guildId !== undefined && { guildId }) },
    bookorbit: { url, ...(publicUrl !== undefined && { publicUrl }), apiKey, safety: { readOnly, dryRun } },
    ...(smtp && { smtp }),
    undoWindowMs,
    databasePath,
    log: { level, pretty, hashSecret, knownSecrets },
  });
}

/** Optional features that are off with this config, as lines for the startup log. */
export function disabledFeatures(config: Config): string[] {
  const off: string[] = [];
  if (config.smtp === undefined) {
    off.push('SMTP not set: email linking is off, admins link members by hand');
  }
  if (config.bookorbit.publicUrl === undefined) {
    off.push('BOOKORBIT_PUBLIC_URL not set: links to BookOrbit are hidden');
  }
  return off;
}

function deepFreeze<T extends object>(value: T): T {
  for (const child of Object.values(value)) {
    if (typeof child === 'object' && child !== null) deepFreeze(child as object);
  }
  return Object.freeze(value);
}
