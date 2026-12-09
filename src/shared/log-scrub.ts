// Keeps secrets and email addresses out of logs, and out of anything else we show (#20).
//
// Every finished log line goes through scrubLine, which parses it and walks every value:
//   1. Field names: a field named like one of SECRET_FIELDS (`email`, `apiKey`, `token`, …) is masked
//      at any depth, in objects and arrays, whatever its value looks like (see maskField).
//   2. Values: every other string goes through scrubText, which masks anything that looks like an
//      email, a BookOrbit API key or a Discord token, even inside a message or an error's text.
// Working on parsed values, not the JSON text, keeps escapes such as \n out of the matches.
//
// Emails become a keyed hash, [email:3f9a1c], so the same address always gets the same tag and
// `npm run log-tag -- user@example.com` finds it. Secrets become a bare type tag, such as [apiKey].
import { createHmac, randomBytes } from 'node:crypto';

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
// BookOrbit API keys start with bo_ or bok_.
const BOOKORBIT_KEY = /\bbok?_[A-Za-z0-9_-]{8,}/g;
// Discord bot tokens: three base64url parts separated by dots.
const DISCORD_TOKEN = /\b[A-Za-z0-9_-]{23,28}\.[A-Za-z0-9_-]{6,7}\.[A-Za-z0-9_-]{27,}/g;

/** Field names whose values are always masked, whatever they contain. Matched at any depth. */
export const SECRET_FIELDS = ['email', 'apiKey', 'token', 'linkCode', 'password', 'authorization'] as const;
export type SecretField = (typeof SECRET_FIELDS)[number];

function isSecretField(key: string): key is SecretField {
  return (SECRET_FIELDS as readonly string[]).includes(key);
}

export interface ScrubOptions {
  /** Key for the email hash. Keep it stable across restarts so tags stay the same. */
  hashSecret: string;
  /** Exact secret values to mask wherever they appear, such as the bot token from the environment. */
  knownSecrets?: readonly string[];
  /**
   * Called each time a value had to be masked by pattern: an email, key or token in a message or in a
   * field not named for it. Field-name masks don't count. Tests use it to fail code that relies on
   * the pattern safety net.
   */
  onPatternHit?: (kind: PatternHit) => void;
}

export type PatternHit = 'email' | 'apiKey' | 'token';

/** A secret for the email hash, for when LOG_HASH_SECRET is not set: tags then hold for one run only. */
export function randomHashSecret(): string {
  return randomBytes(32).toString('hex');
}

/** The tag an email is logged as. Case and surrounding spaces do not change it. */
export function emailTag(email: string, hashSecret: string): string {
  const hash = createHmac('sha256', hashSecret).update(email.trim().toLowerCase()).digest('hex');
  return `[email:${hash.slice(0, 6)}]`;
}

/** The mask for a value found under one of SECRET_FIELDS. */
export function maskField(field: string, value: unknown, hashSecret: string): string {
  if (field === 'email' && typeof value === 'string') return emailTag(value, hashSecret);
  return `[${field}]`;
}

/** Masks emails, API keys, Discord tokens and the known secrets anywhere in `text`. */
export function scrubText(text: string, options: ScrubOptions): string {
  const hit = options.onPatternHit ?? ((): void => undefined);
  let out = text;
  for (const secret of options.knownSecrets ?? []) {
    if (secret.length >= 8 && out.includes(secret)) {
      hit('token');
      out = out.replaceAll(secret, '[token]');
    }
  }
  return out
    .replace(DISCORD_TOKEN, () => {
      hit('token');
      return '[token]';
    })
    .replace(BOOKORBIT_KEY, () => {
      hit('apiKey');
      return '[apiKey]';
    })
    .replace(EMAIL, (email) => {
      hit('email');
      return emailTag(email, options.hashSecret);
    });
}

/** Masks secret fields at any depth and scrubs every string in `value`. */
export function scrubValue(value: unknown, options: ScrubOptions): unknown {
  if (typeof value === 'string') return scrubText(value, options);
  if (Array.isArray(value)) return value.map((item: unknown) => scrubValue(item, options));
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]: [string, unknown]) => [
        key,
        isSecretField(key) ? maskField(key, item, options.hashSecret) : scrubValue(item, options),
      ]),
    );
  }
  return value;
}

/** Scrubs one JSON log line, keeping it valid JSON. A line that is not JSON is scrubbed as text. */
export function scrubLine(line: string, options: ScrubOptions): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return scrubText(line, options);
  }
  return `${JSON.stringify(scrubValue(parsed, options))}\n`;
}

/**
 * Returns every raw email, API key or Discord token in `text`; empty when it is clean. Masked forms
 * such as [email:3f9a1c] and [apiKey] are not leaks. Tests use it to check that nothing leaks.
 */
export function findLeaks(text: string, env: NodeJS.ProcessEnv = process.env): string[] {
  const leaks: string[] = [];
  const token = env.DISCORD_BOT_TOKEN;
  if (token !== undefined && token.length >= 8 && text.includes(token)) leaks.push(token);
  for (const pattern of [DISCORD_TOKEN, BOOKORBIT_KEY, EMAIL]) {
    for (const match of text.matchAll(pattern)) {
      if (!leaks.includes(match[0])) leaks.push(match[0]);
    }
  }
  return leaks;
}
