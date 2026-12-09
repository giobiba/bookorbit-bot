// @ts-check
// Draws the planned issue order, coloured by each issue's state: as a Mermaid graph in the Roadmap issue (label
// `roadmap`), and as light and dark SVG images for the README. Run by .github/workflows/roadmap.yml.
//
//   node scripts/roadmap.mjs [--svg <dir>]  update the Roadmap issue; with --svg, also write roadmap.svg and
//                                           roadmap-dark.svg into <dir> for the workflow to publish
//   node scripts/roadmap.mjs --dry-run      print the Roadmap issue body instead
//
// Needs GITHUB_TOKEN and GITHUB_REPOSITORY (the token is optional for --dry-run on a public repo).
// To change the plan, edit PHASES, EDGES and RELEASES (the issue's graph) and LAYOUT, ARROWS and NOTES (the image).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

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
 * The Mermaid source of the graph, and a one-line Markdown summary.
 * @param {Issue[]} issues every issue and pull request in the repo
 * @returns {{ summary: string, mermaid: string }}
 */
export function renderGraph(issues) {
  const byNumber = new Map(issues.filter((i) => !i.isPullRequest).map((i) => [i.number, i]));
  const placed = PHASES.flatMap((p) => p.issues.map(([n]) => n));
  const isDone = (/** @type {number} */ n) => byNumber.get(n)?.state === 'closed';

  const lines = ['flowchart TD'];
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
  return {
    summary:
      `**${done.length} of ${placed.length}** planned issues closed. Green: closed. Blue: release point. ` +
      'An arrow means the issue at its tail lands first.',
    mermaid: lines.join('\n'),
  };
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
  const graph = renderGraph(issues);
  const missing = renderMissing(issues);
  return [
    '<!-- Written by scripts/roadmap.mjs on every issue change. Edits here are overwritten. -->',
    graph.summary,
    '',
    '```mermaid',
    graph.mermaid,
    '```',
    '',
    ...(missing === '' ? [] : [missing, '']),
    'To change the plan, edit `PHASES`, `EDGES` and `RELEASES` in `scripts/roadmap.mjs`.',
  ].join('\n');
}

/**
 * Where each placed issue sits in the README image: [column 0-4, row 0-5]. Rows 0 and 1 are the Foundation
 * band; each later row is one phase. A new issue needs a spot here (and its arrows in ARROWS) to be drawn.
 * @type {Map<number, [number, number]>}
 */
export const LAYOUT = new Map([
  [13, [1, 0]],
  [22, [4, 0]],
  [20, [0, 1]],
  [15, [2, 1]],
  [23, [4, 1]],
  [16, [0, 2]],
  [17, [1, 2]],
  [19, [2, 2]],
  [24, [3, 2]],
  [21, [4, 2]],
  [11, [1, 3]],
  [18, [2, 3]],
  [14, [4, 3]],
  [2, [0, 4]],
  [3, [1, 4]],
  [5, [2, 4]],
  [6, [3, 4]],
  [4, [4, 4]],
  [12, [0, 5]],
  [7, [1, 5]],
  [8, [2, 5]],
  [9, [3, 5]],
  [10, [4, 5]],
]);

/** A quiet third line under some boxes: a prerequisite that has no arrow, or a reminder. */
const NOTES = new Map([
  [14, 'before release 1'],
  [12, '+ #17, #19'],
  [7, '+ #18'],
  [9, '+ #3'],
]);

/**
 * The arrows of the README image as SVG paths, routed by hand in the gaps between boxes. Paths without an
 * arrowhead are shared trunks that several arrows branch from.
 */
const ARROWS = [
  ['M253 156V200', 'M112 200H652'],
  ['M112 200V256', 'M394 200V256', 'M652 200V256', 'M700 156V256'],
  ['M394 312V356', 'M166 356H535'],
  ['M166 356V412', 'M253 356V412', 'M394 356V412', 'M535 356V412', 'M150 312V412', 'M676 312V412'],
  [
    'M112 468V504H229V568',
    'M253 468V568',
    'M370 468V504H277V568',
    'M535 468V516H301V568',
    'M418 468V528H676V568',
  ],
  ['M313 596H334', 'M394 624V660H156V724'],
  ['M172 752H193', 'M313 752H334', 'M454 752H475', 'M277 724V708H676V724', 'M253 780V816H370V880'],
  ['M172 908H193', 'M313 908H334', 'M595 908H616', 'M418 880V864H676V880', 'M253 936V948H535V936'],
];
const TRUNKS = new Set(['M253 156V200', 'M112 200H652', 'M394 312V356', 'M166 356H535']);

/** GitHub's light and dark palettes. */
const PALETTES = {
  light: {
    page: '#ffffff',
    band: '#f6f8fa',
    ink: '#1f2328',
    quiet: '#59636e',
    edge: '#8c959f',
    good: '#1a7f37',
    accent: '#0969da',
  },
  dark: {
    page: '#0d1117',
    band: '#151b23',
    ink: '#e6edf3',
    quiet: '#9198a1',
    edge: '#6e7681',
    good: '#3fb950',
    accent: '#4493f8',
  },
};

/**
 * @param {string} text
 * @returns {string}
 */
const escapeXml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * The README image as SVG: phases as bands, issues as boxes in fixed columns, straight arrows with right-angle
 * bends. Closed issues are green and open release points blue.
 * @param {Issue[]} issues every issue and pull request in the repo
 * @param {'light' | 'dark'} theme
 * @returns {string}
 */
export function renderSvg(issues, theme) {
  const c = PALETTES[theme];
  const closed = new Set(issues.filter((i) => !i.isPullRequest && i.state === 'closed').map((i) => i.number));
  const labels = new Map(PHASES.flatMap((p) => p.issues));
  const col = (/** @type {number} */ i) => 112 + 141 * i;
  const row = (/** @type {number} */ i) => 100 + 156 * i;
  const placed = [...LAYOUT.keys()];
  const doneCount = placed.filter((n) => closed.has(n)).length;

  const bands = [
    [68, 268, '1 · Foundation'],
    [380, 112, '2 · Core services'],
    [536, 112, '3 · Identity'],
    [692, 112, '4 · Member panel'],
    [848, 112, '5 · Admin flows'],
  ];

  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 984" width="760" height="984" ` +
      `font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" font-size="13">`,
    `<rect width="760" height="984" fill="${c.page}"/>`,
    `<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" ` +
      `orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${c.edge}"/></marker></defs>`,
    `<text x="24" y="30" font-size="15" font-weight="600" fill="${c.ink}">` +
      `Roadmap: ${doneCount} of ${placed.length} planned issues closed</text>`,
    `<text x="24" y="50" font-size="11.5" fill="${c.quiet}">Green: closed. Blue: release point. ` +
      `Arrow: finish this first. "+ #n": also needs an earlier issue.</text>`,
  ];
  for (const [y, h, name] of bands) {
    out.push(`<rect x="12" y="${y}" width="736" height="${h}" rx="10" fill="${c.band}"/>`);
    out.push(
      `<text x="24" y="${Number(y) + 18}" font-size="11.5" font-weight="600" fill="${c.quiet}">${name}</text>`,
    );
  }
  out.push(`<g fill="none" stroke="${c.edge}" stroke-width="1.25">`);
  for (const d of ARROWS.flat()) {
    out.push(`<path d="${d}"${TRUNKS.has(d) ? '' : ' marker-end="url(#arrow)"'}/>`);
  }
  out.push('</g>');
  for (const [n, [ci, ri]] of LAYOUT) {
    const cx = col(ci);
    const y = row(ri);
    const release = RELEASES.get(n);
    const tone = closed.has(n) ? c.good : release === undefined ? undefined : c.accent;
    out.push(
      tone === undefined
        ? `<rect x="${cx - 60}" y="${y}" width="120" height="56" rx="8" fill="none" stroke="${c.edge}" stroke-width="1.25"/>`
        : `<rect x="${cx - 60}" y="${y}" width="120" height="56" rx="8" fill="${tone}" fill-opacity="0.14" stroke="${tone}" stroke-width="2"/>`,
      `<text x="${cx}" y="${y + 20}" text-anchor="middle" font-weight="600" fill="${c.ink}">#${n}</text>`,
      `<text x="${cx}" y="${y + 36}" text-anchor="middle" font-size="11.5" fill="${c.ink}">${escapeXml(labels.get(n) ?? '')}</text>`,
    );
    const note = release?.split(':')[0] ?? NOTES.get(n);
    if (note !== undefined) {
      const strong = release !== undefined;
      out.push(
        `<text x="${cx}" y="${y + 49}" text-anchor="middle" font-size="11.5"${strong ? ' font-weight="600"' : ''} ` +
          `fill="${strong ? c.ink : c.quiet}">${escapeXml(note)}</text>`,
      );
    }
  }
  out.push('</svg>');
  return `${out.join('\n')}\n`;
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

  const svgAt = process.argv.indexOf('--svg');
  const svgDir = svgAt === -1 ? undefined : process.argv[svgAt + 1];
  if (svgDir !== undefined) {
    writeFileSync(join(svgDir, 'roadmap.svg'), renderSvg(issues, 'light'));
    writeFileSync(join(svgDir, 'roadmap-dark.svg'), renderSvg(issues, 'dark'));
  }

  const roadmap = issues.find((i) => !i.isPullRequest && i.state === 'open' && i.labels.includes('roadmap'));
  if (roadmap === undefined) {
    process.stdout.write('No open issue labelled "roadmap" to update.\n');
    return;
  }
  const body = renderIssueBody(issues);
  await github(`/repos/${repo}/issues/${roadmap.number}`, {
    method: 'PATCH',
    body: JSON.stringify({ body }),
  });
  process.stdout.write(`Updated #${roadmap.number}.\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
