// Keeps secrets and email addresses out of logs, and out of anything else we show (#20).
//
// Two layers work together:
//   1. Field names: the logger's redact option masks known fields such as `email`, `apiKey` and
//      `token`, whatever their value looks like (see maskField).
//   2. Values: every finished log line goes through scrubText, which masks anything that looks like an
//      email, a BookOrbit API key or a Discord token, even inside a message or an error's text.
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

export interface ScrubOptions {
  /** Key for the email hash. Keep it stable across restarts so tags stay the same. */
  hashSecret: string;
  /** Exact secret values to mask wherever they appear, such as the bot token from the environment. */
  knownSecrets?: readonly string[];
}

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
  let out = text;
  for (const secret of options.knownSecrets ?? []) {
    if (secret.length >= 8) out = out.replaceAll(secret, '[token]');
  }
  return out
    .replace(DISCORD_TOKEN, '[token]')
    .replace(BOOKORBIT_KEY, '[apiKey]')
    .replace(EMAIL, (email) => emailTag(email, options.hashSecret));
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
