// The bot's logger (#20): pino, writing one JSON object per line to stdout, which Docker keeps.
//
//   logger.info({ bookId }, 'book fetched');
//
// Never build a message from values: put them in the object, so they stay searchable and the field
// masks apply. Emails and secrets are masked anyway (./log-scrub.ts), but only by pattern.
//
// Importing this module reads nothing from the environment. Until main() calls configureLogger, the
// shared logger logs at info, as JSON, with a random email-tag key. Settings (logSettingsFromEnv):
//   LOG_LEVEL        trace, debug, info (default), warn, error, fatal or silent.
//   LOG_PRETTY       true or false. Default: true when stdout is a terminal.
//   LOG_HASH_SECRET  key for email tags. Set it so tags stay the same across restarts; when unset,
//                    a random one is used and tags only match within one run.
import { pino } from 'pino';
import { PinoPretty } from 'pino-pretty';

import { currentLogContext } from './log-context.js';
import type { ScrubOptions } from './log-scrub.js';
import type { PatternHit } from './log-scrub.js';
import { randomHashSecret, scrubLine } from './log-scrub.js';
import { parseFlag } from './parse-flag.js';

export type Logger = pino.Logger;

export const LOG_LEVELS = ['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Anything a log line can be written to. Writes must be synchronous: no async transports. */
export interface LogDestination {
  write(line: string): unknown;
}

export interface LoggerOptions {
  level?: LogLevel;
  hashSecret?: string;
  /** Exact values to mask wherever they appear, such as the Discord token. */
  knownSecrets?: readonly string[];
  /** Where lines go. Default: stdout. */
  destination?: LogDestination;
}

export interface LogSettings {
  level: LogLevel;
  pretty: boolean;
  hashSecret: string;
  knownSecrets: string[];
}

function isLogLevel(value: string): value is LogLevel {
  return (LOG_LEVELS as readonly string[]).includes(value);
}

export function logSettingsFromEnv(env: NodeJS.ProcessEnv = process.env): LogSettings {
  const level = (env.LOG_LEVEL ?? '').trim().toLowerCase();
  if (level !== '' && !isLogLevel(level)) {
    throw new Error(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}, got "${level}"`);
  }
  const hashSecret = env.LOG_HASH_SECRET ?? '';
  const knownSecrets = [env.DISCORD_BOT_TOKEN, env.BOOKORBIT_API_KEY].filter(
    (s): s is string => s !== undefined && s !== '',
  );
  return {
    level: level === '' ? 'info' : level,
    pretty: parseFlag(env.LOG_PRETTY, 'LOG_PRETTY', process.stdout.isTTY),
    hashSecret: hashSecret === '' ? randomHashSecret() : hashSecret,
    knownSecrets,
  };
}

function buildLogger(level: LogLevel, scrub: ScrubOptions, destination: LogDestination): Logger {
  return pino(
    {
      level,
      base: undefined,
      mixin: () => ({ ...currentLogContext() }),
      // Reads `scrub` on every line, so configureLogger can change it later.
      hooks: { streamWrite: (line: string) => scrubLine(line, scrub) },
    },
    destination,
  );
}

function stdout(): LogDestination {
  return pino.destination({ fd: 1, sync: true });
}

/** Makes a standalone logger. The bot uses the shared `logger` below; tests make their own. */
export function createLogger(options: LoggerOptions = {}): Logger {
  const scrub = {
    hashSecret: options.hashSecret ?? randomHashSecret(),
    knownSecrets: options.knownSecrets ?? [],
  };
  return buildLogger(options.level ?? 'info', scrub, options.destination ?? stdout());
}

// The shared logger writes through this forwarder, so its destination can change at once.
const sharedScrub: {
  hashSecret: string;
  knownSecrets: readonly string[];
  onPatternHit?: (kind: PatternHit) => void;
} = {
  hashSecret: randomHashSecret(),
  knownSecrets: [],
};
let target: LogDestination = stdout();
const forwarder: LogDestination = {
  write: (line: string) => target.write(line),
};

/** The bot's logger. */
export const logger: Logger = buildLogger('info', sharedScrub, forwarder);

/** Applies settings to the shared logger. main() calls it once, right after loading config. */
export function configureLogger(settings: LogSettings): void {
  logger.level = settings.level;
  sharedScrub.hashSecret = settings.hashSecret;
  sharedScrub.knownSecrets = settings.knownSecrets;
  target = settings.pretty
    ? PinoPretty({ sync: true, translateTime: 'SYS:HH:MM:ss', ignore: 'pid,hostname' })
    : stdout();
}

/**
 * Sends the shared logger's lines (raw JSON) to `destination` from the next line on. For tests that
 * capture logs; the bot itself never calls it.
 */
export function setLogDestination(destination: LogDestination): void {
  target = destination;
}

/**
 * Calls `listener` whenever the shared logger masks a value by pattern rather than by field name
 * (see ScrubOptions.onPatternHit). For the test setup; the bot itself never calls it.
 */
export function setPatternHitListener(listener: ((kind: PatternHit) => void) | undefined): void {
  sharedScrub.onPatternHit = listener;
}
