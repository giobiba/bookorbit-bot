import { expect, it } from 'vitest';

import type { DryRunEntry, FetchLike } from './safety.js';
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

it('read-only is on by default and dry-run is off', () => {
  expect(safetyFromEnv({})).toEqual({ readOnly: true, dryRun: false });
  expect(safetyFromEnv({ BOOKORBIT_READ_ONLY: 'false', BOOKORBIT_DRY_RUN: '1' })).toEqual({
    readOnly: false,
    dryRun: true,
  });
});

it('unclear flag values are rejected rather than guessed', () => {
  expect(() => parseFlag('maybe', 'X', true)).toThrow(/X must be true or false/);
});

it('read-only lets reads through and refuses writes without sending them', async () => {
  const { calls, fake } = recorder();
  const safeFetch = createSafeFetch({ readOnly: true, dryRun: false }, fake);
  await safeFetch(`${BASE}/libraries`);
  await safeFetch(`${BASE}/libraries/1/books`, { method: 'POST', body: '{}' });
  await expect(safeFetch(`${BASE}/book-requests/5/approve`, { method: 'POST' })).rejects.toThrow(
    ReadOnlyModeError,
  );
  await expect(safeFetch(`${BASE}/books/5`, { method: 'DELETE' })).rejects.toThrow(ReadOnlyModeError);
  expect(calls).toEqual([`GET ${BASE}/libraries`, `POST ${BASE}/libraries/1/books`]);
});

it('dry-run logs writes and returns a fake 202 without sending them', async () => {
  const { calls, fake } = recorder();
  const logs: DryRunEntry[] = [];
  const safeFetch = createSafeFetch({ readOnly: false, dryRun: true }, fake, (m) => logs.push(m));
  const res = await safeFetch(`${BASE}/books/5`, { method: 'PATCH', body: '{"title":"x"}' });
  expect(res.status).toBe(202);
  expect(res.headers.get('x-bookorbit-dry-run')).toBe('1');
  expect(calls).toEqual([]);
  expect(logs).toEqual([{ method: 'PATCH', url: `${BASE}/books/5`, body: { title: 'x' } }]);
});

it('read-only wins over dry-run', async () => {
  const safeFetch = createSafeFetch({ readOnly: true, dryRun: true }, recorder().fake);
  await expect(safeFetch(`${BASE}/books/5`, { method: 'DELETE' })).rejects.toThrow(ReadOnlyModeError);
});

it('with both switches off, writes are sent', async () => {
  const { calls, fake } = recorder();
  await createSafeFetch({ readOnly: false, dryRun: false }, fake)(`${BASE}/books/5`, { method: 'DELETE' });
  expect(calls).toEqual([`DELETE ${BASE}/books/5`]);
});

it('only the known filter POSTs count as reads', () => {
  expect(isChangingRequest('POST', `${BASE}/libraries/3/books/facets`)).toBe(false);
  expect(isChangingRequest('POST', `${BASE}/libraries`)).toBe(true);
  expect(isChangingRequest('get', `${BASE}/anything`)).toBe(false);
});
