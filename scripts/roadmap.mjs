// @ts-check
// Rewrites README.md's Roadmap section and the Roadmap issue (label `roadmap`) with a Mermaid graph of the planned issue order, coloured by
// each issue's state. Run by .github/workflows/roadmap.yml whenever an issue is opened, closed or reopened.
//
//   node scripts/roadmap.mjs            rewrite the graph in README.md and update the Roadmap issue
//                                       (needs GITHUB_TOKEN and GITHUB_REPOSITORY; the workflow commits README.md)
//   node scripts/roadmap.mjs --dry-run  print the Roadmap issue body instead (GITHUB_TOKEN optional)
//
// To change the plan, edit PHASES, EDGES and RELEASES below; the issue follows on the next run.
import { readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

/** @typedef {{ number: number, title: string, state: 'open' | 'closed', labels: string[], isPullRequest: boolean }} Issue */

/** Phases in build order. Each issue is placed by number with a short label. */
export const PHASES = [
  {
    name: '1 · Foundation',
    issues: [
      [13, 'Scaffold'],
      [22, 'Dev environment'],
      [20, 'Logging, errors'],
      [15, 'Config, secrets'],
      [23, 'Testing setup'],
    ],
  },
  {
    name: '2 · Core services',
    issues: [
      [16, 'API client'],
      [17, 'Commands'],
      [19, 'SQLite storage'],
      [24, 'Email sending'],
      [21, 'CI'],
    ],
  },
  {
    name: '3 · Identity',
    issues: [
      [11, 'Link account'],
      [18, 'Permissions'],
      [14, 'Docker'],
    ],
  },
  {
    name: '4 · Member panel',
    issues: [
      [2, '/library panel'],
      [3, 'Search + card'],
      [4, 'Browse'],
      [5, 'Request a book'],
      [6, 'My requests'],
    ],
  },
  {
    name: '5 · Admin flows',
    issues: [
      [12, 'Server setup'],
      [7, 'Admin channel'],
      [8, 'Suggest edit'],
      [9, 'Remove + Undo'],
      [10, 'Share + DMs'],
    ],
  },
];

/** [before, after]: the first issue must land before the second. */
export const EDGES = [
  [13, 20],
  [13, 15],
  [13, 23],
  [22, 23],
  [20, 16],
  [15, 16],
  [15, 17],
  [15, 19],
  [15, 24],
  [23, 21],
  [16, 11],
  [17, 11],
  [19, 11],
  [24, 11],
  [19, 14],
  [11, 18],
  [18, 2],
  [2, 3],
  [3, 4],
  [3, 5],
  [5, 6],
  [17, 12],
  [19, 12],
  [12, 7],
  [18, 7],
  [3, 8],
  [7, 8],
  [3, 9],
  [7, 9],
  [8, 10],
  [9, 10],
];

/** Issues that complete a release. */
export const RELEASES = new Map([
  [4, 'Release 1: read-only'],
  [6, 'Release 2: requests'],
  [10, 'Release 3: complete'],
]);

/** Labels whose issues are never listed as missing from the graph. */
const NOT_WORK = new Set(['roadmap', 'decision']);

/**
 * The Mermaid graph and a one-line summary, as Markdown.
 * @param {Issue[]} issues every issue and pull request in the repo
 * @returns {string}
 */
export function renderGraph(issues) {
  const byNumber = new Map(issues.filter((i) => !i.isPullRequest).map((i) => [i.number, i]));
  const placed = PHASES.flatMap((p) => p.issues.map(([n]) => n));
  const isDone = (/** @type {number} */ n) => byNumber.get(n)?.state === 'closed';

  const lines = ['```mermaid', 'flowchart TD'];
  PHASES.forEach((phase, i) => {
    lines.push(`  subgraph p${i + 1}["${phase.name}"]`);
    for (const [n, label] of phase.issues) {
      const release = RELEASES.get(n);
      lines.push(`    i${n}["#${n} ${label}${release === undefined ? '' : `<br/><b>${release}</b>`}"]`);
    }
    lines.push('  end');
  });
  for (const [from, to] of EDGES) {
    lines.push(`  i${from} --> i${to}`);
  }
  lines.push(
    '  classDef done fill:#dafbe1,stroke:#1a7f37,stroke-width:2px,color:#1f2328',
    '  classDef release fill:#ddf4ff,stroke:#0969da,stroke-width:2px,color:#1f2328',
  );
  const done = placed.filter(isDone);
  const releases = [...RELEASES.keys()].filter((n) => !isDone(n));
  if (done.length > 0) {
    lines.push(`  class ${done.map((n) => `i${n}`).join(',')} done`);
  }
  if (releases.length > 0) {
    lines.push(`  class ${releases.map((n) => `i${n}`).join(',')} release`);
  }
  lines.push('```');

  return [
    `**${done.length} of ${placed.length}** planned issues closed. Green: closed. Blue: release point. ` +
      'An arrow means the issue at its tail lands first.',
    '',
    ...lines,
  ].join('\n');
}

/**
 * Open issues that do work but have no place in the graph yet, as a Markdown list (empty when none).
 * @param {Issue[]} issues
 * @returns {string}
 */
export function renderMissing(issues) {
  const placed = new Set(PHASES.flatMap((p) => p.issues.map(([n]) => n)));
  const missing = issues
    .filter(
      (i) =>
        !i.isPullRequest &&
        i.state === 'open' &&
        !placed.has(i.number) &&
        !i.labels.some((l) => NOT_WORK.has(l)),
    )
    .sort((a, b) => a.number - b.number);
  if (missing.length === 0) {
    return '';
  }
  return [
    '**Open, not placed in the graph yet:**',
    '',
    ...missing.map((i) => `- #${i.number} ${i.title}`),
  ].join('\n');
}

/**
 * The Roadmap issue's body.
 * @param {Issue[]} issues
 * @returns {string}
 */
export function renderIssueBody(issues) {
  const missing = renderMissing(issues);
  return [
    '<!-- Written by scripts/roadmap.mjs on every issue change. Edits here are overwritten. -->',
    renderGraph(issues),
    '',
    ...(missing === '' ? [] : [missing, '']),
    'To change the plan, edit `PHASES`, `EDGES` and `RELEASES` in `scripts/roadmap.mjs`.',
  ].join('\n');
}

export const README_START = '<!-- roadmap:start (written by scripts/roadmap.mjs, do not edit by hand) -->';
export const README_END = '<!-- roadmap:end -->';

/**
 * Replaces the graph between the README markers.
 * @param {string} readme
 * @param {Issue[]} issues
 * @returns {string}
 */
export function updateReadme(readme, issues) {
  const start = readme.indexOf(README_START);
  const end = readme.indexOf(README_END);
  if (start === -1 || end < start) {
    throw new Error('README.md has no roadmap markers.');
  }
  // Blank lines around the graph keep the result as Prettier formats it.
  return `${readme.slice(0, start + README_START.length)}\n\n${renderGraph(issues)}\n\n${readme.slice(end)}`;
}

/**
 * @param {string} path API path, starting with /
 * @param {RequestInit} [init]
 * @returns {Promise<unknown>}
 */
async function github(path, init = {}) {
  const token = process.env['GITHUB_TOKEN'];
  const response = await globalThis.fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      ...(token === undefined || token === '' ? {} : { authorization: `Bearer ${token}` }),
      ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
    },
  });
  if (!response.ok) {
    throw new Error(`GitHub ${init.method ?? 'GET'} ${path}: ${response.status} ${await response.text()}`);
  }
  return response.json();
}

/**
 * Every issue and pull request in the repo, both states.
 * @param {string} repo
 * @returns {Promise<Issue[]>}
 */
async function fetchIssues(repo) {
  /** @type {Issue[]} */
  const all = [];
  for (let page = 1; ; page++) {
    const batch = /** @type {any[]} */ (
      await github(`/repos/${repo}/issues?state=all&per_page=100&page=${page}`)
    );
    for (const raw of batch) {
      all.push({
        number: raw.number,
        title: raw.title,
        state: raw.state,
        labels: raw.labels.map((/** @type {{ name: string }} */ l) => l.name),
        isPullRequest: raw.pull_request !== undefined,
      });
    }
    if (batch.length < 100) {
      return all;
    }
  }
}

async function main() {
  const repo = process.env['GITHUB_REPOSITORY'] ?? 'giobiba/bookorbit-bot';
  const issues = await fetchIssues(repo);
  if (process.argv.includes('--dry-run')) {
    process.stdout.write(`${renderIssueBody(issues)}\n`);
    return;
  }

  const readmePath = fileURLToPath(new URL('../README.md', import.meta.url));
  writeFileSync(readmePath, updateReadme(readFileSync(readmePath, 'utf8'), issues));

  const roadmap = issues.find((i) => !i.isPullRequest && i.state === 'open' && i.labels.includes('roadmap'));
  if (roadmap === undefined) {
    process.stdout.write('No open issue labelled "roadmap"; only README.md was updated.\n');
    return;
  }
  const body = renderIssueBody(issues);
  await github(`/repos/${repo}/issues/${roadmap.number}`, {
    method: 'PATCH',
    body: JSON.stringify({ body }),
  });
  process.stdout.write(`Updated #${roadmap.number} and README.md.\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
