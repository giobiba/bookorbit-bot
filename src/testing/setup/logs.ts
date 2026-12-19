// Runs in every test file (setupFiles in vitest.config.js). For each test it:
//   - captures the shared logger's lines instead of printing them (read them with captureLogs());
//   - fails the test if the logger had to mask an email, a BookOrbit API key or a token by pattern,
//     i.e. code put one in a message or in a field not named for it. The logger's own masking hides
//     such values in the output, so checking the output alone would never fail;
//   - also fails it if any line still holds a raw email, key or the Discord token after masking;
// so a new feature can't rely on the safety net unnoticed, even if nobody wrote a logging test for it.
//   - prints the captured lines when the test fails, to help debugging (leaked values hidden).
// Lines logged outside any test (at import, in beforeAll) are captured and checked the same way.
import { afterAll, afterEach, beforeEach, onTestFailed, onTestFinished } from 'vitest';

import { setLogDestination, setPatternHitListener } from '../../shared/logger.js';
import type { LogCapture } from '../log-capture.js';
import { assertNoLeaks, assertNoPatternMasking, hideLeaks, startLogCapture } from '../log-capture.js';

const outside = startLogCapture();
let capture: LogCapture | undefined;

beforeEach(() => {
  // One shared logger, one capture at a time: concurrent tests would write into each other's.
  if (capture) throw new Error('Log capture does not support concurrent tests (it.concurrent).');
  const mine = startLogCapture();
  capture = mine;
  // Release the capture even when an earlier afterEach threw and this file's afterEach never ran, so
  // one failed cleanup doesn't fail every later test with the concurrency error above.
  onTestFinished(() => {
    if (capture === mine) capture = undefined;
  });
  onTestFailed(() => {
    if (mine.raw.length === 0) return;
    // Leaked values are hidden here too, so a failing run never prints them.
    const shown = mine.raw.map(hideLeaks);
    console.error(`Captured logs (${shown.length} lines):\n${shown.join('\n')}`);
  });
});

afterEach(() => {
  const finished = capture;
  capture = undefined;
  setLogDestination(outside);
  setPatternHitListener((kind) => outside.patternHits.push(kind));
  if (!finished) return;
  assertNoPatternMasking(finished, 'This test');
  assertNoLeaks(finished.raw, 'This test');
});

afterAll(() => {
  assertNoPatternMasking(outside, 'Code outside a test (import or beforeAll)');
  assertNoLeaks(outside.raw, 'Code outside a test (import or beforeAll)');
});
