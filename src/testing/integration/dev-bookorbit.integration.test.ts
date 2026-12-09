// Smoke test for the integration setup itself. API contract tests for the client come with #16.
import { expect, inject, it } from 'vitest';

import { createSafeFetch } from '../../bookorbit/safety.js';
import { REAL_BOOKORBIT_PORT } from './dev-bookorbit.js';

it('talks to the dev BookOrbit, never the real one', async () => {
  const { url, apiKey } = inject('devBookOrbit');
  expect(new URL(url).hostname).toBe('localhost');
  expect(new URL(url).port).not.toBe(String(REAL_BOOKORBIT_PORT));
  expect(apiKey).not.toBe('');

  const safeFetch = createSafeFetch({ readOnly: true, dryRun: false });
  const response = await safeFetch(`${url}/api/v1/auth/setup-status`);
  expect(response.ok).toBe(true);
});
