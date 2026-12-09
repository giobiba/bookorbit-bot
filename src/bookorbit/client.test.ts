import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from 'node:util';

import { BookOrbitClient } from './client.js';
import { createSafeFetch } from './safety.js';

test('logging or serializing the client never shows the API key', () => {
  const client = new BookOrbitClient({
    baseUrl: 'http://localhost:3100',
    apiKey: 'bo_secret_key',
    fetch: createSafeFetch({ readOnly: true, dryRun: false }),
  });
  assert.ok(!inspect(client, { depth: 5 }).includes('bo_secret_key'));
  assert.ok(!JSON.stringify(client).includes('bo_secret_key'));
});
