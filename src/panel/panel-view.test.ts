import { describe, expect, it } from 'vitest';

import { ageText, panelMessage, type PanelState, shortTitle, titleForTile } from './panel-view.js';

describe('shortTitle', () => {
  it.each([
    ['Frankenstein; or, the Modern Prometheus', 'Frankenstein'],
    ['Moby Dick; Or, The Whale', 'Moby Dick'],
    ['Dune: Book One', 'Dune'],
    ['Sherlock Holmes (Annotated)', 'Sherlock Holmes'],
    ['Dune - Book One', 'Dune'],
    ['The Time Machine', 'The Time Machine'],
    ['; odd', '; odd'],
  ])('%s becomes %s', (title, short) => {
    expect(shortTitle(title)).toBe(short);
  });
});

describe('titleForTile', () => {
  it('keeps the whole title when it fits the column', () => {
    expect(titleForTile('Moby Dick; Or, The Whale')).toBe('Moby Dick; Or, The Whale');
    expect(titleForTile('Dune: Book One')).toBe('Dune: Book One');
  });

  it('uses the short form when the whole title does not fit', () => {
    expect(titleForTile('Frankenstein; or, the Modern Prometheus')).toBe('Frankenstein');
  });
});

describe('ageText', () => {
  const now = Date.parse('2026-12-20T12:00:00Z');

  it('counts minutes, hours and days, and never goes below zero', () => {
    expect(ageText('2026-12-20T11:59:30Z', now)).toBe('0m ago');
    expect(ageText('2026-12-20T11:15:00Z', now)).toBe('45m ago');
    expect(ageText('2026-12-20T07:00:00Z', now)).toBe('5h ago');
    expect(ageText('2026-12-09T12:00:00Z', now)).toBe('11d ago');
    expect(ageText('2026-12-21T12:00:00Z', now)).toBe('0m ago');
  });

  it('says "recently" for a date it cannot read', () => {
    expect(ageText('not a date', now)).toBe('recently');
  });
});

describe('panelMessage tiles', () => {
  const longTitle = 'A Very Long Book Name That Cannot Possibly Fit In One Column';
  const state: PanelState = {
    kind: 'ready',
    tiles: { total: 1284, newest: { title: longTitle, addedAt: '2026-12-18T12:00:00Z' }, libraries: [] },
  };

  it('cuts a title that does not fit its column, with an ellipsis', () => {
    const container = panelMessage(state, 'all', Date.parse('2026-12-20T12:00:00Z')).components[0];
    const json = JSON.stringify(container);
    expect(json).toContain('1,284');
    expect(json).toContain('…');
    expect(json).not.toContain(longTitle);
  });
});
