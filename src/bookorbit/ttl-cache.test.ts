import { afterEach, expect, it, vi } from 'vitest';

import { TtlCache } from './ttl-cache.js';

afterEach(() => {
  vi.useRealTimers();
});

function counter(): { load: () => Promise<number>; calls: () => number } {
  let n = 0;
  return { load: () => Promise.resolve(++n), calls: () => n };
}

it('reuses a value until it expires', async () => {
  vi.useFakeTimers();
  const cache = new TtlCache<string, number>(1000);
  const { load, calls } = counter();
  expect(await cache.get('a', load)).toBe(1);
  vi.advanceTimersByTime(999);
  expect(await cache.get('a', load)).toBe(1);
  vi.advanceTimersByTime(1);
  expect(await cache.get('a', load)).toBe(2);
  expect(calls()).toBe(2);
});

it('keeps keys apart', async () => {
  const cache = new TtlCache<number, number>(1000);
  const { load } = counter();
  expect([await cache.get(1, load), await cache.get(2, load), await cache.get(1, load)]).toEqual([1, 2, 1]);
});

it('shares one load between callers that ask at the same time', async () => {
  const cache = new TtlCache<string, number>(1000);
  const { load, calls } = counter();
  expect(await Promise.all([cache.get('a', load), cache.get('a', load)])).toEqual([1, 1]);
  expect(calls()).toBe(1);
});

it('forgets a failed load, so the next caller tries again', async () => {
  const cache = new TtlCache<string, number>(1000);
  await expect(cache.get('a', () => Promise.reject(new Error('down')))).rejects.toThrow('down');
  expect(await cache.get('a', () => Promise.resolve(5))).toBe(5);
});

it('clear forgets everything', async () => {
  const cache = new TtlCache<string, number>(1000);
  const { load } = counter();
  await cache.get('a', load);
  cache.clear();
  expect(await cache.get('a', load)).toBe(2);
});

it('drops expired entries on the next miss, so unread keys do not pile up', async () => {
  vi.useFakeTimers();
  const cache = new TtlCache<number, number>(1000);
  await cache.get(1, () => Promise.resolve(1));
  await cache.get(2, () => Promise.resolve(2));
  vi.advanceTimersByTime(1000);
  await cache.get(3, () => Promise.resolve(3));
  expect(cache.size).toBe(1);
});
