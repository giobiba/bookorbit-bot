// Smoke test for the integration setup itself. The client's API contract tests are in src/bookorbit.
import { expect, inject, it } from 'vitest';

import { createSafeFetch } from '../../bookorbit/safety.js';

it("talks to the dev BookOrbit as the seed's bot account", async () => {
  const { url, apiKey, botUsername } = inject('devBookOrbit');
  const safeFetch = createSafeFetch({ readOnly: true, dryRun: false });
  const response = await safeFetch(`${url}/api/v1/auth/me`, {
    headers: { authorization: `Bearer ${apiKey}` },
  });
  expect(response.ok).toBe(true);
  expect(await response.json()).toMatchObject({ username: botUsername, authenticationMethod: 'api_key' });
});
