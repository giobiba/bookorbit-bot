import { describe, expect, it } from 'vitest';

import { decodeCustomId, encodeCustomId, MAX_CUSTOM_ID_LENGTH } from './custom-id.js';

describe('encodeCustomId', () => {
  it('joins area, action and arguments with colons', () => {
    expect(encodeCustomId({ area: 'panel', action: 'search', args: ['2'] })).toBe('panel:search:2');
    expect(encodeCustomId({ area: 'panel', action: 'library', args: [] })).toBe('panel:library');
  });

  it('refuses parts that would not survive a round trip', () => {
    expect(() => encodeCustomId({ area: 'Panel', action: 'x', args: [] })).toThrow(/area/);
    expect(() => encodeCustomId({ area: 'panel', action: 'a:b', args: [] })).toThrow(/action/);
    expect(() => encodeCustomId({ area: 'panel', action: 'x', args: ['a:b'] })).toThrow(/arguments/);
    expect(() => encodeCustomId({ area: 'panel', action: 'x', args: [''] })).toThrow(/arguments/);
  });

  it('refuses more than the 100 characters Discord allows', () => {
    const args = ['x'.repeat(MAX_CUSTOM_ID_LENGTH)];
    expect(() => encodeCustomId({ area: 'panel', action: 'x', args })).toThrow(/100/);
  });
});

describe('decodeCustomId', () => {
  it('reads back what encodeCustomId made', () => {
    const id = { area: 'panel', action: 'search', args: ['all'] };
    expect(decodeCustomId(encodeCustomId(id))).toEqual(id);
    expect(decodeCustomId('panel:library')).toEqual({ area: 'panel', action: 'library', args: [] });
  });

  it('gives undefined for anything that is not one of ours', () => {
    for (const raw of ['', 'panel', ':search', 'panel:', 'Panel:search', 'panel:search:', 'a:b::c']) {
      expect(decodeCustomId(raw), raw).toBeUndefined();
    }
    expect(decodeCustomId(`panel:x:${'1'.repeat(MAX_CUSTOM_ID_LENGTH)}`)).toBeUndefined();
  });
});
