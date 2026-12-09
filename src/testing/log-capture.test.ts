import { describe, expect, it } from 'vitest';

import { logger } from '../shared/logger.js';
import {
  assertNoLeaks,
  assertNoPatternMasking,
  captureLogs,
  createLogCapture,
  hideLeaks,
  startLogCapture,
} from './log-capture.js';

describe('captureLogs', () => {
  it("gives the current test's shared-logger lines as objects", () => {
    const logs = captureLogs();
    logger.warn({ bookId: 3 }, 'book missing');
    expect(logs).toEqual([expect.objectContaining({ level: 40, msg: 'book missing', bookId: 3 })]);
  });

  it('starts empty for every test', () => {
    expect(captureLogs()).toEqual([]);
  });

  it('holds lines as masked by the logger', () => {
    const logs = captureLogs();
    logger.info({ email: 'member@example.test' }, 'link started');
    expect(logs[0]?.email).toMatch(/^\[email:[0-9a-f]{6}\]$/);
  });
});

describe('createLogCapture', () => {
  it('keeps the raw lines next to the parsed ones', () => {
    const capture = createLogCapture();
    capture.write('{"level":30,"msg":"hi"}\n');
    expect(capture.raw).toEqual(['{"level":30,"msg":"hi"}']);
    expect(capture.lines).toEqual([{ level: 30, msg: 'hi' }]);
  });
});

describe('assertNoLeaks', () => {
  it('passes clean and masked lines', () => {
    expect(() => {
      assertNoLeaks(['{"msg":"ok","email":"[email:3f9a1c]","key":"[apiKey]"}'], 'Test');
    }).not.toThrow();
  });

  it('fails on a raw email or API key, showing only their start', () => {
    const lines = ['{"msg":"ok"}', '{"msg":"sent to member@example.test with bok_abcdefgh12345"}'];
    expect(() => {
      assertNoLeaks(lines, 'This test');
    }).toThrow(/This test logged unmasked secrets or emails \(line 2: bok_…, line 2: memb…\)/);
  });

  it('hides leaks when printing', () => {
    expect(hideLeaks('to member@example.test')).toBe('to [leak]');
  });
});

describe('pattern masking check', () => {
  it('records each value the logger had to mask by pattern, but not field-name masks', () => {
    // A capture of its own, so this test's deliberate hits don't reach the setup file's check.
    const capture = startLogCapture();
    logger.info({ email: 'member@bookorbit.test' }, 'field is fine');
    expect(capture.patternHits).toEqual([]);
    logger.info('raw member@bookorbit.test and bok_abcdefgh12345 in the message');
    expect(capture.patternHits).toEqual(['apiKey', 'email']);
  });

  it('fails a capture with pattern hits unless masking was allowed', () => {
    const capture = createLogCapture();
    capture.patternHits.push('email', 'apiKey', 'email');
    expect(() => {
      assertNoPatternMasking(capture, 'This test');
    }).toThrow(/This test logged a raw email, apiKey in a message/);
    capture.patternMaskingAllowed = true;
    expect(() => {
      assertNoPatternMasking(capture, 'This test');
    }).not.toThrow();
  });
});
