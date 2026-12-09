import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { FetchLike } from './safety.js';
import { createSafeFetch, isChangingRequest, parseFlag, ReadOnlyModeError, safetyFromEnv } from './safety.js';

const BASE = 'http://localhost:3100/api/v1';

function recorder(): { calls: string[]; fake: FetchLike } {
  const calls: string[] = [];
  const fake: FetchLike = (input, init = {}) => {
    calls.push(`${init.method ?? 'GET'} ${input.toString()}`);
    return Promise.resolve(new Response('{}', { status: 200 }));
  };
  return { calls, fake };
}

test('read-only is on by default and dry-run is off', () => {
  assert.deepEqual(safetyFromEnv({}), { readOnly: true, dryRun: false });
  assert.deepEqual(safetyFromEnv({ BOOKORBIT_READ_ONLY: 'false', BOOKORBIT_DRY_RUN: '1' }), {
    readOnly: false,
    dryRun: true,
  });
});

test('unclear flag values are rejected rather than guessed', () => {
  assert.throws(() => parseFlag('maybe', 'X', true), /X must be true or false/);
});

test('read-only lets reads through and refuses writes without sending them', async () => {
  const { calls, fake } = recorder();
  const safeFetch = createSafeFetch({ readOnly: true, dryRun: false }, fake);
  await safeFetch(`${BASE}/libraries`);
  await safeFetch(`${BASE}/libraries/1/books`, { method: 'POST', body: '{}' });
  await assert.rejects(safeFetch(`${BASE}/book-requests/5/approve`, { method: 'POST' }), ReadOnlyModeError);
  await assert.rejects(safeFetch(`${BASE}/books/5`, { method: 'DELETE' }), ReadOnlyModeError);
  assert.deepEqual(calls, [`GET ${BASE}/libraries`, `POST ${BASE}/libraries/1/books`]);
});

test('dry-run logs writes and returns a fake 202 without sending them', async () => {
  const { calls, fake } = recorder();
  const logs: string[] = [];
  const safeFetch = createSafeFetch({ readOnly: false, dryRun: true }, fake, (m) => logs.push(m));
  const res = await safeFetch(`${BASE}/books/5`, { method: 'PATCH', body: '{"title":"x"}' });
  assert.equal(res.status, 202);
  assert.equal(res.headers.get('x-bookorbit-dry-run'), '1');
  assert.deepEqual(calls, []);
  assert.match(logs[0], /\[dry-run\] would send PATCH .*\/books\/5 \{"title":"x"\}/);
});

test('read-only wins over dry-run', async () => {
  const safeFetch = createSafeFetch({ readOnly: true, dryRun: true }, recorder().fake);
  await assert.rejects(safeFetch(`${BASE}/books/5`, { method: 'DELETE' }), ReadOnlyModeError);
});

test('with both switches off, writes are sent', async () => {
  const { calls, fake } = recorder();
  await createSafeFetch({ readOnly: false, dryRun: false }, fake)(`${BASE}/books/5`, { method: 'DELETE' });
  assert.deepEqual(calls, [`DELETE ${BASE}/books/5`]);
});

test('only the known filter POSTs count as reads', () => {
  assert.equal(isChangingRequest('POST', `${BASE}/libraries/3/books/facets`), false);
  assert.equal(isChangingRequest('POST', `${BASE}/libraries`), true);
  assert.equal(isChangingRequest('get', `${BASE}/anything`), false);
});
