import { inspect } from 'node:util';

import { expect, it } from 'vitest';

import { BookOrbitClient } from './client.js';
import { createSafeFetch } from './safety.js';

it('logging or serializing the client never shows the API key', () => {
  const client = new BookOrbitClient({
    baseUrl: 'http://localhost:3100',
    apiKey: 'bo_secret_key',
    fetch: createSafeFetch({ readOnly: true, dryRun: false }),
  });
  expect(inspect(client, { depth: 5 })).not.toContain('bo_secret_key');
  expect(JSON.stringify(client)).not.toContain('bo_secret_key');
});
