// @ts-check
import { describe, expect, it } from 'vitest';

import { PHASES, README_END, README_START, renderGraph, renderIssueBody, updateReadme } from './roadmap.mjs';

/** @typedef {import('./roadmap.mjs').Issue} Issue */

/**
 * @param {number} number
 * @param {'open' | 'closed'} state
 * @param {Partial<Issue>} [extra]
 * @returns {Issue}
 */
function issue(number, state, extra = {}) {
  return { number, title: `Issue ${number}`, state, labels: [], isPullRequest: false, ...extra };
}

describe('renderGraph', () => {
  it('marks closed issues done and counts them', () => {
    const graph = renderGraph([issue(13, 'closed'), issue(22, 'closed'), issue(15, 'open')]);
    expect(graph).toContain('class i13,i22 done');
    const planned = PHASES.flatMap((p) => p.issues).length;
    expect(graph).toContain(`**2 of ${planned}** planned issues closed.`);
  });

  it('ignores a closed pull request that shares a number pattern', () => {
    const graph = renderGraph([issue(15, 'closed', { isPullRequest: true })]);
    expect(graph).not.toContain(' done\n');
    expect(graph).not.toMatch(/class [^\n]*i15[^\n]* done/);
  });

  it('shows open release points in blue and closed ones in green', () => {
    const graph = renderGraph([issue(4, 'closed'), issue(6, 'open')]);
    expect(graph).toContain('class i4 done');
    expect(graph).toContain('class i6,i10 release');
  });

  it('is a fenced Mermaid flowchart with every edge', () => {
    const graph = renderGraph([]);
    expect(graph).toMatch(/```mermaid\nflowchart TD\n[\s\S]*```$/);
    expect(graph).toContain('i15 --> i16');
  });
});

describe('renderIssueBody', () => {
  it('lists open work missing from the graph, but not decisions or the roadmap itself', () => {
    const body = renderIssueBody([
      issue(37, 'open', { title: 'Run the bot outside Docker' }),
      issue(1, 'open', { labels: ['decision'] }),
      issue(40, 'open', { labels: ['roadmap'] }),
      issue(41, 'closed'),
    ]);
    expect(body).toContain('- #37 Run the bot outside Docker');
    expect(body).not.toContain('- #1 ');
    expect(body).not.toContain('- #40 ');
    expect(body).not.toContain('- #41 ');
  });

  it('leaves the list out when nothing is missing', () => {
    expect(renderIssueBody([])).not.toContain('not placed');
  });
});

describe('updateReadme', () => {
  const readme = `# Title\n\n${README_START}\nold graph\n${README_END}\n\n## Next\n`;

  it('replaces only the text between the markers', () => {
    const updated = updateReadme(readme, [issue(13, 'closed')]);
    expect(updated).not.toContain('old graph');
    expect(updated.startsWith(`# Title\n\n${README_START}\n\n**1 of`)).toBe(true);
    expect(updated.endsWith(`\`\`\`\n\n${README_END}\n\n## Next\n`)).toBe(true);
  });

  it('gives the same README when nothing changed', () => {
    const once = updateReadme(readme, [issue(13, 'closed')]);
    expect(updateReadme(once, [issue(13, 'closed')])).toBe(once);
  });

  it('refuses a README without markers', () => {
    expect(() => updateReadme('# Title\n', [])).toThrow('no roadmap markers');
  });
});
