// What a member sees when something goes wrong (#20). Every failure maps to one code from a fixed list,
// and the member sees only that code's sentence, the code and a ref that matches the log line:
//
//   BookOrbit isn't responding right now. Try again in a minute.
//   Code `BO-DOWN` · ref `K7Q2XM`
//
// Features throw UserFacingError with a code for failures they expect. Anything else is sorted into a
// code by classifyError, falling back to INTERNAL. No runtime value ever reaches the member's text.
import { randomInt } from 'node:crypto';

import { BookOrbitHttpError } from '../bookorbit/errors.js';
import { ReadOnlyModeError } from '../bookorbit/safety.js';

export const USER_ERRORS = {
  'NOT-LINKED': 'Link your BookOrbit account first.',
  'NO-ACCESS': "You don't have access to that.",
  'BO-DOWN': "BookOrbit isn't responding right now. Try again in a minute.",
  'BO-ERROR': 'BookOrbit had a problem with that. Try again in a minute.',
  'BO-AUTH': "The bot can't sign in to BookOrbit. Tell an admin.",
  'READ-ONLY': 'Changes are turned off right now.',
  EXPIRED: 'That panel expired. Run /library again.',
  INTERNAL: 'Something went wrong. If it keeps happening, tell an admin.',
} as const;
export type UserErrorCode = keyof typeof USER_ERRORS;

/** A failure the member should hear about. Its text comes only from USER_ERRORS. */
export class UserFacingError extends Error {
  constructor(
    readonly code: UserErrorCode,
    options?: { cause?: unknown },
  ) {
    super(`${code}: ${USER_ERRORS[code]}`, options);
    this.name = 'UserFacingError';
  }
}

/** The code for any error. */
export function classifyError(err: unknown): UserErrorCode {
  if (err instanceof UserFacingError) return err.code;
  if (err instanceof ReadOnlyModeError) return 'READ-ONLY';
  if (err instanceof BookOrbitHttpError) {
    if (err.status === 401 || err.status === 403) return 'BO-AUTH';
    // Timed out or rate limited: temporary, like the server being down.
    if (err.status === 408 || err.status === 429) return 'BO-DOWN';
    if (err.status >= 500) return 'BO-ERROR';
    return 'INTERNAL';
  }
  if (err instanceof Error) {
    // fetch() rejects with "fetch failed" when the server cannot be reached, and with a TimeoutError
    // when AbortSignal.timeout runs out.
    if (err.name === 'TimeoutError') return 'BO-DOWN';
    if (err instanceof TypeError && err.message === 'fetch failed') return 'BO-DOWN';
  }
  return 'INTERNAL';
}

// No 0/O or 1/I, so a ref read aloud or retyped still matches.
const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A short id that ties what the member saw to the log line, such as "K7Q2XM". */
export function newErrorRef(): string {
  return Array.from({ length: 6 }, () => REF_ALPHABET[randomInt(REF_ALPHABET.length)]).join('');
}

/** The text a member sees for a code. */
export function userErrorText(code: UserErrorCode, ref: string): string {
  return `${USER_ERRORS[code]}\nCode \`${code}\` · ref \`${ref}\``;
}
