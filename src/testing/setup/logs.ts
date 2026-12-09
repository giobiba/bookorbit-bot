// Runs in every test file (setupFiles in vitest.config.js). For each test it:
//   - captures the shared logger's lines instead of printing them (read them with captureLogs());
//   - fails the test if any line holds a raw email, a BookOrbit API key or the Discord token, so a
//     new feature can't leak one unnoticed, even if nobody wrote a logging test for it;
//   - prints the captured lines when the test fails, to help debugging (leaked values hidden).
// Lines logged outside any test (at import, in beforeAll) are captured and checked the same way.
import { afterAll, afterEach, beforeEach, onTestFailed } from 'vitest';

import { setLogDestination } from '../../shared/logger.js';
import type { LogCapture } from '../log-capture.js';
import { assertNoLeaks, hideLeaks, startLogCapture } from '../log-capture.js';

const outside = startLogCapture();
let capture: LogCapture | undefined;

beforeEach(() => {
  const mine = startLogCapture();
  capture = mine;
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
  if (finished) assertNoLeaks(finished.raw, 'This test');
});

afterAll(() => {
  assertNoLeaks(outside.raw, 'Code outside a test (import or beforeAll)');
});
