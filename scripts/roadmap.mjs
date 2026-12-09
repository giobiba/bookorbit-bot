// @ts-check
// Draws the plan from the issues themselves, coloured by each issue's state: as a Mermaid graph in the Roadmap
// issue (label `roadmap`), and as light and dark SVG images for the README. Run by .github/workflows/roadmap.yml.
//
//   node scripts/roadmap.mjs [--svg <dir>]  update the Roadmap issue; with --svg, also write roadmap.svg and
//                                           roadmap-dark.svg into <dir> for the workflow to publish
//   node scripts/roadmap.mjs --dry-run      print the Roadmap issue body instead
//
// Needs GITHUB_TOKEN and GITHUB_REPOSITORY (the token is optional for --dry-run on a public repo). With
// ROADMAP_CLOSED_ISSUE set to the number of an issue that was just closed, it also comments on the Roadmap issue
// when that closes the issue's phase.
//
// The plan, as decided in #49:
//   phase       the issue's milestone ("1 · Foundation" …), ordered by its leading number. No milestone: unplanned.
//   order       GitHub's native "blocked by" relationships between issues in the graph.
//   release     the `release` label marks the issue that completes a release; its card shows RELEASE_TAG.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

/**
 * @typedef {{
 *   number: number,
 *   title: string,
 *   state: 'open' | 'closed',
 *   labels: string[],
 *   milestone: string | undefined,
 *   blockedByCount: number,
 *   isPullRequest: boolean,
 * }} Issue
 * @typedef {{ name: string, issues: Issue[], closed: number, complete: boolean }} Phase
 * @typedef {{
 *   phases: Phase[],
 *   edges: [number, number][],
 *   releases: Map<number, string>,
 *   unplanned: Issue[],
 * }} Plan
 */

/** The label that marks the issue completing a release, and what its card shows until releases get names. */
const RELEASE_LABEL = 'release';
const RELEASE_TAG = 'Release';

/** Labels whose issues are never listed as unplanned work. */
const NOT_WORK = new Set(['roadmap', 'decision']);

/**
 * The leading number of a milestone title, for ordering phases ("2 · Core services" → 2).
 * @param {string} name
 * @returns {number}
 */
const phaseOrder = (name) => {
  const match = /^\s*(\d+)/.exec(name);
  return match === null ? Number.MAX_SAFE_INTEGER : Number(match[1]);
};

/**
 * The plan read from the issues: phases from milestones, edges from "blocked by", releases from the label.
 * @param {Issue[]} issues every issue and pull request in the repo
 * @param {Map<number, number[]>} blockedBy for each issue, the issues it is blocked by
 * @returns {Plan}
 */
export function buildPlan(issues, blockedBy) {
  const real = issues.filter((i) => !i.isPullRequest);
  /** @type {Map<string, Issue[]>} */
  const byPhase = new Map();
  for (const issue of real) {
    if (issue.milestone !== undefined) {
      byPhase.set(issue.milestone, [...(byPhase.get(issue.milestone) ?? []), issue]);
    }
  }
  const phases = [...byPhase.entries()]
    .sort(([a], [b]) => phaseOrder(a) - phaseOrder(b) || a.localeCompare(b))
    .map(([name, members]) => {
      const closed = members.filter((i) => i.state === 'closed').length;
      return { name, issues: members, closed, complete: closed === members.length };
    });

  const inGraph = new Set(phases.flatMap((p) => p.issues.map((i) => i.number)));
  /** @type {[number, number][]} */
  const edges = [];
  for (const [to, froms] of [...blockedBy.entries()].sort(([a], [b]) => a - b)) {
    for (const from of [...froms].sort((a, b) => a - b)) {
      if (inGraph.has(from) && inGraph.has(to) && from !== to) {
        edges.push([from, to]);
      }
    }
  }
  sortPhaseIssues(phases, edges);

  /** @type {Map<number, string>} */
  const releases = new Map();
  for (const issue of phases.flatMap((p) => p.issues)) {
    if (issue.labels.includes(RELEASE_LABEL)) {
      releases.set(issue.number, RELEASE_TAG);
    }
  }

  const unplanned = real
    .filter((i) => i.state === 'open' && i.milestone === undefined && !i.labels.some((l) => NOT_WORK.has(l)))
    .sort((a, b) => a.number - b.number);
  return { phases, edges, releases, unplanned };
}

/**
 * The row of each issue inside its phase: the longest chain of in-phase "blocked by" above it.
 * @param {Phase[]} phases
 * @param {[number, number][]} edges
 * @returns {Map<number, number>}
 */
export function phaseRanks(phases, edges) {
  /** @type {Map<number, number>} */
  const phaseOf = new Map();
  phases.forEach((p, index) => p.issues.forEach((i) => phaseOf.set(i.number, index)));
  /** @type {Map<number, number>} */
  const rank = new Map([...phaseOf.keys()].map((n) => [n, 0]));
  const local = edges.filter(([a, b]) => phaseOf.get(a) === phaseOf.get(b));
  // Longest path by relaxation; stops after |V| rounds so a cycle cannot loop forever.
  for (let round = 0; round < rank.size; round++) {
    let changed = false;
    for (const [from, to] of local) {
      const next = (rank.get(from) ?? 0) + 1;
      if (next > (rank.get(to) ?? 0) && next < rank.size) {
        rank.set(to, next);
        changed = true;
      }
    }
    if (!changed) {
      break;
    }
  }
  return rank;
}

/**
 * Sorts each phase's issues by row, then number, so the graph reads in build order.
 * @param {Phase[]} phases
 * @param {[number, number][]} edges
 */
function sortPhaseIssues(phases, edges) {
  const rank = phaseRanks(phases, edges);
  for (const phase of phases) {
    phase.issues.sort((a, b) => (rank.get(a.number) ?? 0) - (rank.get(b.number) ?? 0) || a.number - b.number);
  }
}

/**
 * The edges without those implied by a longer path (a → c when a → b → c exists), for a less busy image.
 * @param {[number, number][]} edges
 * @returns {[number, number][]}
 */
export function reduceEdges(edges) {
  /** @type {Map<number, number[]>} */
  const next = new Map();
  for (const [a, b] of edges) {
    next.set(a, [...(next.get(a) ?? []), b]);
  }
  /**
   * @param {number} from
   * @param {number} to
   * @returns {boolean} whether `to` is reachable from `from` without the direct edge
   */
  const reachableAround = (from, to) => {
    const stack = (next.get(from) ?? []).filter((n) => n !== to);
    const seen = new Set(stack);
    while (stack.length > 0) {
      const n = /** @type {number} */ (stack.pop());
      if (n === to) {
        return true;
      }
      for (const m of next.get(n) ?? []) {
        if (!seen.has(m)) {
          seen.add(m);
          stack.push(m);
        }
      }
    }
    return false;
  };
  return edges.filter(([a, b]) => !reachableAround(a, b));
}

/**
 * Text for a Mermaid label in double quotes.
 * @param {string} text
 * @returns {string}
 */
const escapeMermaid = (text) => text.replace(/"/g, '#quot;').replace(/</g, '#lt;').replace(/>/g, '#gt;');

/**
 * One line per phase count, such as "1 · Foundation 5/5 ✓".
 * @param {Plan} plan
 * @returns {string}
 */
const phaseCounts = (plan) =>
  plan.phases.map((p) => `${p.name} ${p.closed}/${p.issues.length}${p.complete ? ' ✓' : ''}`).join(', ');

/**
 * The Mermaid source of the graph, and a Markdown summary.
 * @param {Plan} plan
 * @returns {{ summary: string, mermaid: string }}
 */
export function renderGraph(plan) {
  const all = plan.phases.flatMap((p) => p.issues);
  const lines = ['flowchart TD'];
  plan.phases.forEach((phase, index) => {
    const name = escapeMermaid(phase.name) + (phase.complete ? ' ✓ complete' : '');
    lines.push(`  subgraph p${index + 1}["${name}"]`);
    for (const issue of phase.issues) {
      const release = plan.releases.get(issue.number);
      const tag = release === undefined ? '' : `<br/><b>${release}</b>`;
      lines.push(`    i${issue.number}["#${issue.number} ${escapeMermaid(issue.title)}${tag}"]`);
    }
    lines.push('  end');
  });
  for (const [from, to] of plan.edges) {
    lines.push(`  i${from} --> i${to}`);
  }
  lines.push(
    '  classDef done fill:#dafbe1,stroke:#1a7f37,stroke-width:2px,color:#1f2328',
    '  classDef release fill:#ddf4ff,stroke:#0969da,stroke-width:2px,color:#1f2328',
  );
  const done = all.filter((i) => i.state === 'closed').map((i) => i.number);
  const releases = [...plan.releases.keys()].filter((n) => !done.includes(n));
  if (done.length > 0) {
    lines.push(`  class ${done.map((n) => `i${n}`).join(',')} done`);
  }
  if (releases.length > 0) {
    lines.push(`  class ${releases.map((n) => `i${n}`).join(',')} release`);
  }
  plan.phases.forEach((phase, index) => {
    if (phase.complete) {
      lines.push(`  style p${index + 1} stroke:#1a7f37,stroke-width:3px`);
    }
  });
  return {
    summary:
      `**${done.length} of ${all.length}** planned issues closed (${phaseCounts(plan)}). Green: closed. ` +
      'Blue: release point. An arrow means the issue at its tail lands first.',
    mermaid: lines.join('\n'),
  };
}

/**
 * Open work issues with no phase milestone, as a Markdown list (empty when none).
 * @param {Plan} plan
 * @returns {string}
 */
export function renderUnplanned(plan) {
  if (plan.unplanned.length === 0) {
    return '';
  }
  return [
    '**Unplanned (open, no phase milestone):**',
    '',
    ...plan.unplanned.map((i) => `- #${i.number} ${i.title}`),
  ].join('\n');
}

/**
 * The Roadmap issue's body.
 * @param {Plan} plan
 * @returns {string}
 */
export function renderIssueBody(plan) {
  const graph = renderGraph(plan);
  const unplanned = renderUnplanned(plan);
  return [
    '<!-- Written by scripts/roadmap.mjs on every issue change. Edits here are overwritten. -->',
    graph.summary,
    '',
    '```mermaid',
    graph.mermaid,
    '```',
    '',
    ...(unplanned === '' ? [] : [unplanned, '']),
    'To change the plan, set an issue\'s phase milestone, its "blocked by" links, or the `release` label.',
  ].join('\n');
}

/** Image geometry, in SVG pixels. */
const BOX = { width: 124, height: 72 };
const COLUMN = 141;
/** Vertical space between two rows of boxes, also across bands: band bottom + gap + band top. */
const ROW_GAP = 82;
/** The band's top keeps its title clear of the lanes that run over a row (two levels deep). */
const BAND = { top: 48, bottom: 22, gap: ROW_GAP - 48 - 22 };
/** Distance of the first lane over or under a row, and between lanes. */
const LANE = { first: 12, step: 8 };
const MARGIN = { side: 12, top: 68 };
const MIN_COLUMNS = 5;
/** A phase whose first issue leads to this many issues in the phase puts its first issues on a row of their own. */
const FAN_OUT_ROW = 3;

/**
 * @typedef {{ x: number, y: number }} Point
 * @typedef {{
 *   width: number,
 *   height: number,
 *   bands: { y: number, height: number, phase: Phase }[],
 *   boxes: Map<number, Point>,
 *   arrows: string[],
 *   notes: Map<number, number[]>,
 * }} Layout
 */

/**
 * The rows of a phase. Usually one row in build order, so chains read left to right; a phase whose first issues
 * fan out to FAN_OUT_ROW or more issues (Foundation) puts those first issues on a row above the rest.
 * @param {Phase} phase
 * @param {[number, number][]} edges
 * @returns {number[][]}
 */
export function phaseRows(phase, edges) {
  const members = new Set(phase.issues.map((i) => i.number));
  const local = edges.filter(([a, b]) => members.has(a) && members.has(b));
  const roots = [...members].filter((n) => !local.some(([, b]) => b === n));
  const fansOut = roots.some((r) => local.filter(([a]) => a === r).length >= FAN_OUT_ROW);
  if (!fansOut || roots.length === members.size) {
    return [[...members]];
  }
  return [roots, [...members].filter((n) => !roots.includes(n))];
}

/**
 * Orders one row: an issue comes after the issues in the row it is blocked by. Among those ready, it prefers a
 * child of the issue just placed (so chains stay together), then the one whose blockers above sit furthest left,
 * then the longer chain still to come, then the lower number.
 * @param {number[]} row
 * @param {[number, number][]} edges
 * @param {Map<number, number | undefined>} want the average column of each issue's blockers above, if any
 * @returns {number[]}
 */
function orderRow(row, edges, want) {
  const inRow = new Set(row);
  const local = edges.filter(([a, b]) => inRow.has(a) && inRow.has(b));
  /** @type {Map<number, number>} */
  const depth = new Map();
  const chain = (/** @type {number} */ n, /** @type {Set<number>} */ seen = new Set()) => {
    const known = depth.get(n);
    if (known !== undefined) {
      return known;
    }
    seen.add(n);
    const below = local.filter(([a, b]) => a === n && !seen.has(b)).map(([, b]) => chain(b, seen) + 1);
    const result = Math.max(0, ...below);
    depth.set(n, result);
    return result;
  };
  /** @type {number[]} */
  const out = [];
  while (out.length < row.length) {
    const ready = row.filter(
      (n) => !out.includes(n) && local.every(([a, b]) => b !== n || out.includes(a) || a === n),
    );
    // A cycle leaves nothing ready: take the rest in number order.
    const pool = ready.length > 0 ? ready : row.filter((n) => !out.includes(n));
    const last = out.at(-1);
    const isChild = (/** @type {number} */ n) => (local.some(([a, b]) => a === last && b === n) ? 0 : 1);
    pool.sort(
      (a, b) =>
        isChild(a) - isChild(b) ||
        (want.get(a) ?? Infinity) - (want.get(b) ?? Infinity) ||
        chain(b) - chain(a) ||
        a - b,
    );
    out.push(/** @type {number} */ (pool[0]));
  }
  return out;
}

/**
 * Columns for k boxes with nothing to line up with, centred: side by side (3 of 5: 2, 3, 4, counting from 1),
 * except that an even number in an odd number of columns leaves the middle column empty so the row stays
 * symmetric (2 of 5: 2 and 4).
 * @param {number} k
 * @param {number} columns
 * @returns {number[]}
 */
export function centred(k, columns) {
  const start = Math.floor((columns - k) / 2);
  const out = Array.from({ length: k }, (_, i) => start + i);
  if (columns % 2 === 1 && k % 2 === 0 && k < columns) {
    // Shift the right half one column over, leaving the middle column empty.
    return out.map((c, i) => (i >= k / 2 ? c + 1 : c));
  }
  return out;
}

/**
 * Columns for an ordered row, left to right, as close as possible to each issue's wanted column. A row with no
 * wishes is centred (see centred).
 * @param {number[]} row
 * @param {Map<number, number | undefined>} want
 * @param {number} columns
 * @returns {number[]}
 */
function placeRow(row, want, columns) {
  const k = row.length;
  if (row.every((n) => want.get(n) === undefined)) {
    return centred(k, columns);
  }
  const cost = (/** @type {number} */ i, /** @type {number} */ c) => {
    const w = want.get(/** @type {number} */ (row[i]));
    return w === undefined ? 0 : Math.abs(c - w);
  };
  // best[i][c]: lowest cost with issue i in column c; from[i][c]: the column of issue i - 1 then.
  const best = row.map(() => Array.from({ length: columns }, () => Infinity));
  const from = row.map(() => Array.from({ length: columns }, () => -1));
  for (let c = 0; c < columns; c++) {
    /** @type {number[]} */ (best[0])[c] = cost(0, c);
  }
  for (let i = 1; i < k; i++) {
    for (let c = i; c < columns; c++) {
      for (let p = i - 1; p < c; p++) {
        const total = /** @type {number} */ (best[i - 1]?.[p]) + cost(i, c) + 0.01 * (c - p - 1);
        if (total < /** @type {number} */ (best[i]?.[c])) {
          /** @type {number[]} */ (best[i])[c] = total;
          /** @type {number[]} */ (from[i])[c] = p;
        }
      }
    }
  }
  const last = /** @type {number[]} */ (best[k - 1]);
  let c = last.indexOf(Math.min(...last));
  /** @type {number[]} */
  const out = [];
  for (let i = k - 1; i >= 0; i--) {
    out[i] = c;
    c = /** @type {number} */ (from[i]?.[c]);
  }
  return out;
}

/**
 * Places the image: a band per phase, each with one or two rows (phaseRows), boxes in columns near the issues
 * they are blocked by, and right-angle arrows. An arrow joins boxes in the same row or in neighbouring rows; a
 * longer edge becomes a "+ #n" note on the later box. Edges implied by a longer path are left out.
 * @param {Plan} plan
 * @returns {Layout}
 */
export function layout(plan) {
  const reduced = reduceEdges(plan.edges);
  const rows = plan.phases.map((phase) => phaseRows(phase, plan.edges));
  const columns = Math.max(MIN_COLUMNS, ...rows.flat().map((row) => row.length));
  /** @type {Map<number, number>} */
  const rowOf = new Map();
  rows.flat().forEach((row, index) => row.forEach((n) => rowOf.set(n, index)));
  const rowGap = (/** @type {number} */ a, /** @type {number} */ b) => (rowOf.get(b) ?? 0) - (rowOf.get(a) ?? 0);

  /** @type {Map<number, number>} */
  const columnOf = new Map();
  /**
   * The average column of the given issues that are placed already.
   * @param {number[]} issues
   * @returns {number | undefined}
   */
  const average = (issues) => {
    const placed = issues.flatMap((n) => columnOf.get(n) ?? []);
    return placed.length === 0 ? undefined : placed.reduce((a, b) => a + b, 0) / placed.length;
  };
  /**
   * @param {number[]} row
   * @param {'parents' | 'children'} by
   */
  const layRow = (row, by) => {
    /** @type {Map<number, number | undefined>} */
    const want = new Map(
      row.map((n) => [
        n,
        average(
          by === 'parents'
            ? reduced.filter(([a, b]) => b === n && rowGap(a, b) === 1).map(([a]) => a)
            : reduced.filter(([a, b]) => a === n && rowGap(a, b) === 1).map(([, b]) => b),
        ),
      ]),
    );
    const ordered = orderRow(row, reduced, want);
    placeRow(ordered, want, columns).forEach((c, i) => columnOf.set(/** @type {number} */ (ordered[i]), c));
  };
  for (const phaseRowsHere of rows) {
    if (phaseRowsHere.length === 2) {
      // The lower row first, then the first issues above the issues they lead to.
      layRow(/** @type {number[]} */ (phaseRowsHere[1]), 'parents');
      layRow(/** @type {number[]} */ (phaseRowsHere[0]), 'children');
    } else {
      layRow(/** @type {number[]} */ (phaseRowsHere[0]), 'parents');
    }
  }

  /** @type {Layout['bands']} */
  const bands = [];
  /** @type {Map<number, Point>} */
  const boxes = new Map();
  /** @type {number[]} */
  const rowY = [];
  let y = MARGIN.top;
  plan.phases.forEach((phase, index) => {
    const here = rows[index] ?? [];
    const height = BAND.top + here.length * BOX.height + (here.length - 1) * ROW_GAP + BAND.bottom;
    bands.push({ y, height, phase });
    here.forEach((row, r) => {
      const top = y + BAND.top + r * (BOX.height + ROW_GAP);
      rowY.push(top);
      for (const n of row) {
        boxes.set(n, { x: MARGIN.side + 16 + (columnOf.get(n) ?? 0) * COLUMN, y: top });
      }
    });
    y += height + BAND.gap;
  });

  const drawn = reduced.filter(([a, b]) => rowGap(a, b) === 0 || rowGap(a, b) === 1);
  /** @type {Map<number, number[]>} */
  const notes = new Map();
  for (const [a, b] of reduced) {
    if (!drawn.some(([x, z]) => x === a && z === b)) {
      notes.set(b, [...(notes.get(b) ?? []), a]);
    }
  }
  return {
    width: 2 * MARGIN.side + 32 + (columns - 1) * COLUMN + BOX.width,
    height: y - BAND.gap + MARGIN.side,
    bands,
    boxes,
    arrows: routeArrows(drawn, boxes, rowOf, rowY),
    notes,
  };
}

/**
 * Right-angle arrows. Neighbours in a row are joined side to side; issues further apart in a row by a path
 * over the top of the row (under it when that lane is taken). Between rows, an arrow leaves the bottom of its
 * box, runs along a lane in the gap (one lane per box it leaves from) and drops into the top of the next box,
 * where arrows arriving together are spread apart.
 * @param {[number, number][]} edges
 * @param {Map<number, Point>} boxes
 * @param {Map<number, number>} rowOf
 * @param {number[]} rowY
 * @returns {string[]}
 */
function routeArrows(edges, boxes, rowOf, rowY) {
  const at = (/** @type {number} */ n) => /** @type {Point} */ (boxes.get(n));
  const mid = (/** @type {number} */ n) => at(n).x + BOX.width / 2;
  /** @type {string[]} */
  const paths = [];

  // Arrows that enter a box from above: from the next row up, and the over-the-top paths in its own row.
  const sameRow = edges.filter(([a, b]) => rowOf.get(a) === rowOf.get(b));
  const between = (/** @type {number} */ a, /** @type {number} */ b) =>
    [...boxes.keys()].some(
      (n) => rowOf.get(n) === rowOf.get(a) && at(n).x > Math.min(at(a).x, at(b).x) && at(n).x < Math.max(at(a).x, at(b).x),
    );
  const sideBySide = sameRow.filter(([a, b]) => !between(a, b));
  const around = sameRow.filter(([a, b]) => between(a, b));
  const down = edges.filter(([a, b]) => (rowOf.get(b) ?? 0) - (rowOf.get(a) ?? 0) === 1);

  for (const [a, b] of sideBySide) {
    const leftToRight = at(a).x < at(b).x;
    const y = at(a).y + BOX.height / 2;
    const x1 = leftToRight ? at(a).x + BOX.width : at(a).x;
    const x2 = leftToRight ? at(b).x : at(b).x + BOX.width;
    paths.push(`M${x1} ${y}H${x2}`);
  }

  // Lanes over and under a row, nearest first; a span takes the first lane in its row that it doesn't overlap.
  /** @type {{ row: number, lo: number, hi: number, side: 'over' | 'under', level: number }[]} */
  const lanes = [];
  for (const [a, b] of around) {
    const row = rowOf.get(a) ?? 0;
    const lo = Math.min(at(a).x, at(b).x);
    const hi = Math.max(at(a).x, at(b).x);
    for (let i = 0; ; i++) {
      const side = i % 2 === 0 ? 'over' : 'under';
      const level = Math.floor(i / 2);
      const clash = lanes.some((l) => l.row === row && l.side === side && l.level === level && l.lo < hi && lo < l.hi);
      if (!clash) {
        lanes.push({ row, lo, hi, side, level });
        break;
      }
    }
  }
  around.forEach(([a, b], i) => {
    const { side, level } = lanes[i] ?? { side: 'over', level: 0 };
    const x1 = mid(a) + 16;
    const x2 = mid(b) + (at(b).x > at(a).x ? 16 : -16);
    const offset = LANE.first + LANE.step * level;
    if (side === 'over') {
      paths.push(`M${x1} ${at(a).y}V${at(a).y - offset}H${x2}V${at(b).y}`);
    } else {
      const bottom = at(a).y + BOX.height;
      paths.push(`M${x1} ${bottom}V${bottom + offset}H${x2}V${bottom}`);
    }
  });

  /**
   * The depth taken by the lanes on one side of a row.
   * @param {number} row
   * @param {'over' | 'under'} side
   * @returns {number}
   */
  const reserved = (row, side) => {
    const levels = lanes.filter((l) => l.row === row && l.side === side).map((l) => l.level);
    return levels.length === 0 ? 0 : LANE.first + LANE.step * Math.max(...levels);
  };

  // Spread the arrows that arrive at the same box top, ordered by where they come from.
  /** @type {Map<number, number[]>} */
  const arriving = new Map();
  for (const [a, b] of down) {
    arriving.set(b, [...(arriving.get(b) ?? []), a]);
  }
  /** @type {Map<string, number>} */
  const entryX = new Map();
  for (const [b, sources] of arriving) {
    sources.sort((p, q) => mid(p) - mid(q));
    // A source straight above keeps the middle; otherwise the arrows are centred on the box.
    const straight = sources.findIndex((a) => Math.abs(mid(a) - mid(b)) < 0.5);
    const centre = straight === -1 ? (sources.length - 1) / 2 : straight;
    sources.forEach((a, i) => entryX.set(`${a}>${b}`, mid(b) + (i - centre) * 16));
  }
  // One lane per source box in each gap, so arrows from different boxes never share a horizontal line.
  /** @type {Map<number, number[]>} */
  const sourcesByGap = new Map();
  for (const [a, b] of down) {
    if (Math.abs(mid(a) - (entryX.get(`${a}>${b}`) ?? 0)) > 0.5) {
      const gap = rowOf.get(a) ?? 0;
      const list = sourcesByGap.get(gap) ?? [];
      if (!list.includes(a)) {
        sourcesByGap.set(gap, [...list, a]);
      }
    }
  }
  for (const [a, b] of down) {
    const x1 = mid(a);
    const x2 = entryX.get(`${a}>${b}`) ?? mid(b);
    const y1 = at(a).y + BOX.height;
    const y2 = at(b).y;
    if (Math.abs(x1 - x2) <= 0.5) {
      paths.push(`M${x1} ${y1}V${y2}`);
      continue;
    }
    const gap = rowOf.get(a) ?? 0;
    const sources = [...(sourcesByGap.get(gap) ?? [])].sort((p, q) => mid(p) - mid(q));
    const lane = sources.indexOf(a);
    // Between the lanes under this row and those over the next, so no two lanes share a line.
    const top = (rowY[gap] ?? 0) + BOX.height + reserved(gap, 'under');
    const bottom = y2 - reserved(gap + 1, 'over');
    const y = top + ((lane + 1) * (bottom - top)) / (sources.length + 1);
    paths.push(`M${x1} ${y1}V${y}H${x2}V${y2}`);
  }
  return paths;
}

/**
 * Splits a title into at most `lines` lines of about `width` characters, ending in "…" when cut.
 * @param {string} text
 * @param {number} width
 * @param {number} lines
 * @returns {string[]}
 */
export function wrap(text, width, lines) {
  /** @type {string[]} */
  const out = [];
  let current = '';
  for (const word of text.split(/\s+/).filter((w) => w !== '')) {
    const candidate = current === '' ? word : `${current} ${word}`;
    if (candidate.length <= width || current === '') {
      current = candidate;
    } else {
      out.push(current);
      current = word;
    }
  }
  if (current !== '') {
    out.push(current);
  }
  const kept = out.slice(0, lines).map((line) => (line.length > width ? `${line.slice(0, width - 1)}…` : line));
  if (out.length > lines) {
    const last = kept[lines - 1] ?? '';
    kept[lines - 1] = `${last.slice(0, width - 1).trimEnd()}…`;
  }
  return kept;
}

/** A warm off-white light palette, and GitHub's dark one. */
const PALETTES = {
  light: {
    page: '#fbf9f4',
    band: '#f2eee5',
    ink: '#2b2925',
    quiet: '#6b665c',
    edge: '#a49e92',
    good: '#2e7d3c',
    accent: '#2b6cb0',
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
const escapeXml = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The README image as SVG: phases as bands, issues as boxes, right-angle arrows for "blocked by". Closed issues are
 * green, open release points blue, and a phase whose issues are all closed gets a green outline and tag.
 * @param {Plan} plan
 * @param {'light' | 'dark'} theme
 * @returns {string}
 */
export function renderSvg(plan, theme) {
  const c = PALETTES[theme];
  const place = layout(plan);
  const all = plan.phases.flatMap((p) => p.issues);
  const doneCount = all.filter((i) => i.state === 'closed').length;

  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${place.width} ${place.height}" width="${place.width}" ` +
      `height="${place.height}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, ` +
      `sans-serif" font-size="13">`,
    `<rect width="${place.width}" height="${place.height}" fill="${c.page}"/>`,
    `<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" ` +
      `orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${c.edge}"/></marker></defs>`,
    `<text x="24" y="30" font-size="15" font-weight="600" fill="${c.ink}">` +
      `Roadmap: ${doneCount} of ${all.length} planned issues closed</text>`,
    `<text x="24" y="50" font-size="11.5" fill="${c.quiet}">Green: closed. Blue: release point. ` +
      `Arrow: finish this first. "+ #n": also needs an earlier issue.</text>`,
  ];
  for (const band of place.bands) {
    const { phase } = band;
    out.push(
      phase.complete
        ? `<rect x="${MARGIN.side}" y="${band.y}" width="${place.width - 2 * MARGIN.side}" height="${band.height}" ` +
            `rx="10" fill="${c.band}" stroke="${c.good}" stroke-width="2"/>`
        : `<rect x="${MARGIN.side}" y="${band.y}" width="${place.width - 2 * MARGIN.side}" height="${band.height}" ` +
            `rx="10" fill="${c.band}"/>`,
      `<text x="24" y="${band.y + 18}" font-size="11.5" font-weight="600" fill="${c.quiet}">` +
        `${escapeXml(phase.name)} <tspan font-weight="400">${phase.closed}/${phase.issues.length}</tspan>` +
        (phase.complete ? ` <tspan fill="${c.good}">✓ complete</tspan>` : '') +
        '</text>',
    );
  }
  out.push(`<g fill="none" stroke="${c.edge}" stroke-width="1.25">`);
  for (const d of place.arrows) {
    out.push(`<path d="${d}" marker-end="url(#arrow)"/>`);
  }
  out.push('</g>');
  for (const issue of all) {
    const at = place.boxes.get(issue.number);
    if (at === undefined) {
      continue;
    }
    const cx = at.x + BOX.width / 2;
    const release = plan.releases.get(issue.number);
    const tone = issue.state === 'closed' ? c.good : release === undefined ? undefined : c.accent;
    const rect = `x="${at.x}" y="${at.y}" width="${BOX.width}" height="${BOX.height}" rx="8"`;
    out.push(`<rect ${rect} fill="${c.page}"/>`);
    out.push(
      tone === undefined
        ? `<rect ${rect} fill="none" stroke="${c.edge}" stroke-width="1.25"/>`
        : `<rect ${rect} fill="${tone}" fill-opacity="0.14" stroke="${tone}" stroke-width="2"/>`,
      `<text x="${cx}" y="${at.y + 18}" text-anchor="middle" font-weight="600" fill="${c.ink}">#${issue.number}</text>`,
    );
    wrap(issue.title, 19, 2).forEach((line, i) => {
      out.push(
        `<text x="${cx}" y="${at.y + 34 + 14 * i}" text-anchor="middle" font-size="11" fill="${c.ink}">` +
          `${escapeXml(line)}</text>`,
      );
    });
    const note = (place.notes.get(issue.number) ?? []).map((n) => `#${n}`).join(', ');
    if (release !== undefined || note !== '') {
      out.push(
        `<text x="${cx}" y="${at.y + 65}" text-anchor="middle" font-size="11">` +
          (release === undefined ? '' : `<tspan font-weight="600" fill="${c.accent}">${escapeXml(release)}</tspan>`) +
          (note === '' ? '' : `<tspan fill="${c.quiet}">${release === undefined ? '' : ' '}+ ${note}</tspan>`) +
          '</text>',
      );
    }
  }
  out.push('</svg>');
  return `${out.join('\n')}\n`;
}

/**
 * The phase that closing this issue completed, if any.
 * @param {Plan} plan
 * @param {number} closedIssue
 * @returns {Phase | undefined}
 */
export function completedPhase(plan, closedIssue) {
  return plan.phases.find((p) => p.complete && p.issues.some((i) => i.number === closedIssue));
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
        milestone: raw.milestone?.title ?? undefined,
        blockedByCount: raw.issue_dependencies_summary?.total_blocked_by ?? 0,
        isPullRequest: raw.pull_request !== undefined,
      });
    }
    if (batch.length < 100) {
      return all;
    }
  }
}

/**
 * The "blocked by" issues of every planned issue that has any.
 * @param {string} repo
 * @param {Issue[]} issues
 * @returns {Promise<Map<number, number[]>>}
 */
async function fetchBlockedBy(repo, issues) {
  /** @type {Map<number, number[]>} */
  const blockedBy = new Map();
  for (const issue of issues) {
    if (issue.isPullRequest || issue.milestone === undefined || issue.blockedByCount === 0) {
      continue;
    }
    const raw = /** @type {{ number: number }[]} */ (
      await github(`/repos/${repo}/issues/${issue.number}/dependencies/blocked_by?per_page=100`)
    );
    blockedBy.set(
      issue.number,
      raw.map((b) => b.number),
    );
  }
  return blockedBy;
}

async function main() {
  const repo = process.env['GITHUB_REPOSITORY'] ?? 'giobiba/bookorbit-bot';
  const issues = await fetchIssues(repo);
  const plan = buildPlan(issues, await fetchBlockedBy(repo, issues));
  if (process.argv.includes('--dry-run')) {
    process.stdout.write(`${renderIssueBody(plan)}\n`);
    return;
  }

  const svgAt = process.argv.indexOf('--svg');
  const svgDir = svgAt === -1 ? undefined : process.argv[svgAt + 1];
  if (svgDir !== undefined) {
    writeFileSync(join(svgDir, 'roadmap.svg'), renderSvg(plan, 'light'));
    writeFileSync(join(svgDir, 'roadmap-dark.svg'), renderSvg(plan, 'dark'));
  }

  const roadmap = issues.find((i) => !i.isPullRequest && i.state === 'open' && i.labels.includes('roadmap'));
  if (roadmap === undefined) {
    process.stdout.write('No open issue labelled "roadmap" to update.\n');
    return;
  }
  const current = /** @type {{ body: string | null }} */ (await github(`/repos/${repo}/issues/${roadmap.number}`));
  const body = renderIssueBody(plan);
  if (current.body === body) {
    process.stdout.write(`#${roadmap.number} is up to date.\n`);
  } else {
    await github(`/repos/${repo}/issues/${roadmap.number}`, {
      method: 'PATCH',
      body: JSON.stringify({ body }),
    });
    process.stdout.write(`Updated #${roadmap.number}.\n`);
  }

  const closed = Number(process.env['ROADMAP_CLOSED_ISSUE'] ?? '');
  const phase = Number.isInteger(closed) && closed > 0 ? completedPhase(plan, closed) : undefined;
  if (phase !== undefined) {
    await github(`/repos/${repo}/issues/${roadmap.number}/comments`, {
      method: 'POST',
      body: JSON.stringify({
        body: `Phase **${phase.name}** is complete: all ${phase.issues.length} of its issues are closed (last: #${closed}).`,
      }),
    });
    process.stdout.write(`Announced that ${phase.name} is complete.\n`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
