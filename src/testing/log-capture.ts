// Captures the shared logger's lines in tests, so they can be checked and kept off the screen.
// The setup file (./setup/logs.ts) starts a fresh capture before every test; a test reads it with
// captureLogs():
//
//   const logs = captureLogs();
//   await runInteraction(click.interaction, handler);
//   expect(logs).toContainEqual(expect.objectContaining({ level: 50, msg: 'interaction failed' }));
//
// Lines are pino's JSON objects as written, after masking: `level` is pino's number (30 info,
// 40 warn, 50 error), and emails and secrets already appear as [email:3f9a1c], [apiKey], [token].
import type { PatternHit } from '../shared/log-scrub.js';
import { findLeaks } from '../shared/log-scrub.js';
import type { LogDestination } from '../shared/logger.js';
import { setLogDestination, setPatternHitListener } from '../shared/logger.js';

export interface LogLine {
  level: number;
  msg?: string;
  [field: string]: unknown;
}

export interface LogCapture extends LogDestination {
  /** Parsed lines, in order. The array is live: it grows as the code under test logs. */
  readonly lines: LogLine[];
  /** The same lines exactly as written. */
  readonly raw: string[];
  /** Values the logger had to mask by pattern (see ScrubOptions.onPatternHit), in order. */
  readonly patternHits: PatternHit[];
  /** Set by allowPatternMasking(): the test means to log raw values, to test the masking itself. */
  patternMaskingAllowed: boolean;
}

export function createLogCapture(): LogCapture {
  const lines: LogLine[] = [];
  const raw: string[] = [];
  return {
    lines,
    raw,
    patternHits: [],
    patternMaskingAllowed: false,
    write(line: string): void {
      raw.push(line.trimEnd());
      lines.push(JSON.parse(line) as LogLine);
    },
  };
}

let current: LogCapture | undefined;

/** Starts a fresh capture and points the shared logger at it. Called by the setup file. */
export function startLogCapture(): LogCapture {
  const capture = createLogCapture();
  current = capture;
  setLogDestination(capture);
  setPatternHitListener((kind) => capture.patternHits.push(kind));
  return capture;
}

/**
 * Lets the current test log raw emails, keys or tokens for the logger to mask, without failing.
 * Only for tests of the masking itself; feature code must never rely on it.
 */
export function allowPatternMasking(): void {
  if (!current) throw new Error('No log capture running: is src/testing/setup/logs.ts in vitest.config.js?');
  current.patternMaskingAllowed = true;
}

/** Throws if the logger had to mask anything by pattern, unless the test allowed it. */
export function assertNoPatternMasking(capture: LogCapture, where: string): void {
  if (capture.patternMaskingAllowed || capture.patternHits.length === 0) return;
  const kinds = [...new Set(capture.patternHits)].join(', ');
  throw new Error(
    `${where} logged a raw ${kinds} in a message or in a field not named for it. The logger masked it, but ` +
      'only by pattern. Put the value in a field the logger always masks (email, apiKey, token, …) or ' +
      'leave it out. In a test of the masking itself, call allowPatternMasking() first.',
  );
}

/** The current test's log lines, as objects. Live: read it after the code under test has run. */
export function captureLogs(): LogLine[] {
  if (!current) throw new Error('No log capture running: is src/testing/setup/logs.ts in vitest.config.js?');
  return current.lines;
}

/** Throws if `lines` leak anything. Shows only the start of each leaked value. */
export function assertNoLeaks(lines: readonly string[], where: string): void {
  const found = lines.flatMap((line, i) =>
    findLeaks(line).map((leak) => `line ${i + 1}: ${leak.slice(0, 4)}…`),
  );
  if (found.length > 0) {
    throw new Error(
      `${where} logged unmasked secrets or emails (${found.join(', ')}). ` +
        'Put such values in log fields the logger masks, or mask them before logging (src/shared/log-scrub.ts).',
    );
  }
}

/** `line` with every leaked value replaced by [leak], for printing. */
export function hideLeaks(line: string): string {
  return findLeaks(line).reduce((out, leak) => out.replaceAll(leak, '[leak]'), line);
}
