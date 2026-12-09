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
import { findLeaks } from '../shared/log-scrub.js';
import type { LogDestination } from '../shared/logger.js';
import { setLogDestination } from '../shared/logger.js';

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
}

export function createLogCapture(): LogCapture {
  const lines: LogLine[] = [];
  const raw: string[] = [];
  return {
    lines,
    raw,
    write(line: string): void {
      raw.push(line.trimEnd());
      lines.push(JSON.parse(line) as LogLine);
    },
  };
}

let current: LogCapture | undefined;

/** Starts a fresh capture and points the shared logger at it. Called by the setup file. */
export function startLogCapture(): LogCapture {
  current = createLogCapture();
  setLogDestination(current);
  return current;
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
