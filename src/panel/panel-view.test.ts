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

describe('the newest title in its tile', () => {
  const tileLine = (title: string): string => {
    const tiles = { total: 1, newest: { title, addedAt: '2026-12-18T12:00:00Z' }, libraries: [] };
    const message = panelMessage({ kind: 'ready', tiles }, 'all', Date.parse('2026-12-20T12:00:00Z'));
    const container = JSON.parse(JSON.stringify(message.components[0])) as {
      components: { content?: string }[];
    };
    return (
      container.components.find((c) => c.content?.startsWith('### ') === true)?.content?.split('\n')[0] ?? ''
    );
  };
  /** The middle tile's headline, without the padding around it. */
  const headline = (title: string): string => tileLine(title).split(/[\u2000-\u200a]+/)[1] ?? '';

  it.each([
    ['C** and __init__', '**C\\*\\* and \\_\\_init\\_\\_**'],
    ['||a|| ~b~ `c`', '**\\|\\|a\\|\\| \\~b\\~ \\`c\\`**'],
    ['[x](y) <@1>', '**\\[x\\](y) \\<@1\\>**'],
    ['Back\\slash', '**Back\\\\slash**'],
  ])('shows %s as written', (title, shown) => {
    expect(headline(title)).toBe(shown);
  });

  it('pads the next tile by the title as shown, not counting the backslashes', () => {
    // "_" and "-" count as the same width, so only the escaping differs between the two.
    const paddingAfter = (title: string): string[] => tileLine(title).match(/[\u2000-\u200a]+/g) ?? [];
    expect(paddingAfter('__init__')).toHaveLength(2);
    expect(paddingAfter('__init__')).toEqual(paddingAfter('--init--'));
  });

  it('turns line breaks into spaces', () => {
    expect(headline('Two\r\nLines')).toBe('**Two Lines**');
  });

  it('cuts a long title at a word end', () => {
    expect(headline('The Curious Incident of the Dog in the Night-Time')).toBe(
      '**The Curious Incident of the Dog in…**',
    );
  });

  it.each([',', ' \u2013', ' \u2014'])('drops a "%s" left before the "…"', (mark) => {
    // The last word can't fit, so the cut falls right after the mark.
    expect(headline(`The Curious Incident of the Dog${mark} Nightingales`)).toBe(
      '**The Curious Incident of the Dog…**',
    );
  });

  it.each(['', '   ', '\n\t'])('shows "–" for a blank title %j', (title) => {
    expect(headline(title)).toBe('**–**');
  });

  it('cuts a single very long word mid-word', () => {
    expect(headline('a'.repeat(80))).toMatch(/^\*\*a+…\*\*$/);
  });

  it('never splits an emoji', () => {
    expect(headline('👨‍👩‍👧'.repeat(40))).toMatch(/^\*\*(👨‍👩‍👧)+…\*\*$/u);
  });
});
