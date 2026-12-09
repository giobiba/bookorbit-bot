import { describe, expect, it } from 'vitest';

import { formatDuration, parseDuration } from './duration.js';

const MIN = 60_000;

describe('parseDuration', () => {
  it.each([
    ['30m', 30 * MIN],
    ['1h', 60 * MIN],
    ['1h30m', 90 * MIN],
    ['2d', 2 * 24 * 60 * MIN],
    [' 1H 30M ', 90 * MIN],
    ['1d 2h  3m', (24 * 60 + 2 * 60 + 3) * MIN],
    ['90m', 90 * MIN],
  ])('reads %j', (text, ms) => {
    expect(parseDuration(text)).toBe(ms);
  });

  it.each(['', '0m', '1', 'h', '1 0m', '1h3 0m', '30s', '1.5h', '-1h', '1w', 'soon'])(
    'rejects %j',
    (text) => {
      expect(parseDuration(text)).toBeUndefined();
    },
  );
});

describe('formatDuration', () => {
  it('writes the shortest form and round-trips', () => {
    expect(formatDuration(90 * MIN)).toBe('1h30m');
    expect(formatDuration(24 * 60 * MIN)).toBe('1d');
    expect(formatDuration(0)).toBe('0m');
    expect(parseDuration(formatDuration(1563 * MIN))).toBe(1563 * MIN);
  });
});
