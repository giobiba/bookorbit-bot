// Smoke test for the integration setup itself. API contract tests for the client come with #16.
import { expect, inject, it } from 'vitest';

import { createSafeFetch } from '../../bookorbit/safety.js';

it('talks to the dev BookOrbit the seed set up', async () => {
  const { url, apiKey } = inject('devBookOrbit');
  expect(apiKey).not.toBe('');

  const safeFetch = createSafeFetch({ readOnly: true, dryRun: false });
  const response = await safeFetch(`${url}/api/v1/auth/setup-status`);
  expect(response.ok).toBe(true);
});
