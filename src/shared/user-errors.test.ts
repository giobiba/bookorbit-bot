import { describe, expect, it } from 'vitest';

import { BookOrbitHttpError } from '../bookorbit/errors.js';
import { ReadOnlyModeError } from '../bookorbit/safety.js';
import { classifyError, newErrorRef, USER_ERRORS, userErrorText, UserFacingError } from './user-errors.js';

describe('classifyError', () => {
  it.each([
    [new UserFacingError('NOT-LINKED'), 'NOT-LINKED'],
    [new ReadOnlyModeError('DELETE', 'http://x/books/1'), 'READ-ONLY'],
    [new BookOrbitHttpError(401, 'GET', '/libraries'), 'BO-AUTH'],
    [new BookOrbitHttpError(403, 'GET', '/libraries'), 'BO-AUTH'],
    [new BookOrbitHttpError(502, 'GET', '/libraries'), 'BO-ERROR'],
    [new BookOrbitHttpError(408, 'GET', '/libraries'), 'BO-DOWN'],
    [new BookOrbitHttpError(429, 'GET', '/libraries'), 'BO-DOWN'],
    [new BookOrbitHttpError(404, 'GET', '/books/9'), 'INTERNAL'],
    [new TypeError('fetch failed'), 'BO-DOWN'],
    [new DOMException('timed out', 'TimeoutError'), 'BO-DOWN'],
    [new TypeError('x is undefined'), 'INTERNAL'],
    ['a string', 'INTERNAL'],
  ])('%s → %s', (err, code) => {
    expect(classifyError(err)).toBe(code);
  });
});

describe('userErrorText', () => {
  it('shows only the fixed sentence, the code and the ref', () => {
    expect(userErrorText('BO-DOWN', 'K7Q2XM')).toBe(
      `${USER_ERRORS['BO-DOWN']}\nCode \`BO-DOWN\` · ref \`K7Q2XM\``,
    );
  });
});

describe('newErrorRef', () => {
  it('is six characters without look-alikes', () => {
    for (let i = 0; i < 50; i++) expect(newErrorRef()).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
  });
});

describe('UserFacingError', () => {
  it('keeps the cause for the logs', () => {
    const cause = new Error('internal detail');
    expect(new UserFacingError('NO-ACCESS', { cause }).cause).toBe(cause);
  });
});
