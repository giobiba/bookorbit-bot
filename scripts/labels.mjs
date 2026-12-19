// @ts-check
// The repo's labels and roadmap milestones, and the labels a PR gets from its title (CONTRIBUTING.md, "Issues and
// labels").
//
//   node scripts/labels.mjs --dry-run   print what a sync would change
//   node scripts/labels.mjs             create, rename, update and delete labels, and create missing milestones
//   node scripts/labels.mjs --pr <n>    set PR <n>'s type, subtype and scope labels from its title (pr-labels.yml)
//
// Needs GITHUB_TOKEN and GITHUB_REPOSITORY (the token is optional for --dry-run on a public repo).
// A sync never deletes a label that isn't in DELETE, so labels added by hand survive it.
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { SCOPES } from './git-conventions.mjs';

/** @typedef {{ name: string, color: string, description: string }} Label */
/** @typedef {{ title: string, description?: string }} Milestone */
/**
 * @typedef {| { kind: 'rename', from: string, label: Label }
 *   | { kind: 'create', label: Label }
 *   | { kind: 'update', label: Label }
 *   | { kind: 'delete', name: string }
 *   | { kind: 'milestone', milestone: Milestone }} Action
 */

/** Exactly one per issue. The PR title's type picks one for PRs too. */
export const ISSUE_TYPES = ['feature', 'bug', 'chore'];

/** Conventional Commit type → issue type label. Every type not listed here is a chore. */
const TYPE_LABEL = { feat: 'feature', fix: 'bug' };

/** Commit types that also get a label of their own name on PRs, next to `chore`. */
export const SUBTYPES = ['ci', 'docs', 'test', 'build', 'refactor', 'perf', 'revert'];

const SUBTYPE_COLOR = 'c5def5';
const SCOPE_COLOR = 'fef2c0';

/** @type {Label[]} */
export const LABELS = [
  { name: 'feature', color: '5865f2', description: 'User-facing bot feature (feat)' },
  { name: 'bug', color: 'd73a4a', description: "Something isn't working (fix)" },
  { name: 'chore', color: '0e8a16', description: 'Setup, tooling, CI, docs, tests, refactors' },
  ...SUBTYPES.map((type) => ({ name: type, color: SUBTYPE_COLOR, description: `PR of type ${type}` })),
  ...SCOPES.map((scope) => ({
    name: `scope:${scope}`,
    color: SCOPE_COLOR,
    description: `PR scoped (${scope})`,
  })),
  { name: 'needs-triage', color: 'ededed', description: 'Triage: maintainer needs to evaluate this issue' },
  {
    name: 'needs-info',
    color: 'fbca04',
    description: 'Triage: waiting on the reporter for more information',
  },
  { name: 'ready-for-agent', color: '0e8a16', description: 'Triage: fully specified, ready for an agent' },
  { name: 'ready-for-human', color: '5319e7', description: 'Triage: needs a human to decide or implement' },
  { name: 'wontfix', color: 'ffffff', description: 'Triage: will not be actioned' },
  { name: 'decision', color: 'f0b232', description: 'Agreed decisions' },
  { name: 'roadmap', color: '0969da', description: 'The issue that shows the roadmap graph' },
  { name: 'release', color: '1d76db', description: 'Completes a release on the roadmap' },
  { name: 'dependencies', color: '0366d6', description: 'Pull requests that update a dependency file' },
  { name: 'javascript', color: '168700', description: 'Pull requests that update javascript code' },
  { name: 'github_actions', color: '000000', description: 'Pull requests that update GitHub Actions code' },
];

/** Old name → new name. Renaming keeps the label on every issue that has it. */
export const RENAMES = { setup: 'chore' };

/** Labels removed by a sync. Anything not declared and not listed here is left alone. */
export const DELETE = [
  'enhancement',
  'documentation',
  'duplicate',
  'invalid',
  'question',
  'help wanted',
  'good first issue',
  'accessibility',
];

/** Roadmap phases, in build order. An issue without a milestone is unplanned. */
/** @type {Milestone[]} */
export const MILESTONES = [
  { title: '1 · Foundation' },
  { title: '2 · Core services' },
  { title: '3 · Identity' },
  { title: '4 · Member panel' },
  { title: '5 · Admin flows' },
];

/** Labels set from a PR title, and removed again when the title changes. */
export const PR_TITLE_LABELS = [...ISSUE_TYPES, ...SUBTYPES, ...SCOPES.map((scope) => `scope:${scope}`)];

const HEADER = /^(?<type>[a-z]+)(?:\((?<scope>[a-z0-9-]+)\))?!?: \S/;

/**
 * The labels a PR gets from its Conventional Commit title: its type, its subtype for chores, and its scope.
 * A title that doesn't parse gets none (CI rejects it anyway).
 * @param {string} title
 * @returns {string[]}
 */
export function labelsForTitle(title) {
  const groups = HEADER.exec(title)?.groups;
  if (groups === undefined) {
    return [];
  }
  const { type, scope } = groups;
  if (type === undefined) {
    return [];
  }
  const labels = [/** @type {Record<string, string>} */ (TYPE_LABEL)[type] ?? 'chore'];
  if (SUBTYPES.includes(type)) {
    labels.push(type);
  }
  if (scope !== undefined && SCOPES.includes(scope)) {
    labels.push(`scope:${scope}`);
  }
  return labels;
}

/**
 * What a sync has to do to turn the repo's labels and milestones into the declared ones.
 * @param {Label[]} current
 * @param {Milestone[]} milestones
 * @returns {Action[]}
 */
export function planSync(current, milestones) {
  /** @type {Action[]} */
  const actions = [];
  const byName = new Map(current.map((label) => [label.name.toLowerCase(), label]));
  const has = (/** @type {string} */ name) => byName.has(name.toLowerCase());

  for (const [from, to] of Object.entries(RENAMES)) {
    const label = LABELS.find((l) => l.name === to);
    if (label !== undefined && has(from) && !has(to)) {
      actions.push({ kind: 'rename', from, label });
      byName.delete(from.toLowerCase());
      // The rename also sets the declared color and description.
      byName.set(to.toLowerCase(), label);
    }
  }
  for (const label of LABELS) {
    const existing = byName.get(label.name.toLowerCase());
    if (existing === undefined) {
      actions.push({ kind: 'create', label });
    } else if (
      existing.name !== label.name ||
      existing.color.toLowerCase() !== label.color ||
      existing.description !== label.description
    ) {
      actions.push({ kind: 'update', label });
    }
  }
  for (const name of DELETE) {
    const existing = byName.get(name.toLowerCase());
    if (existing !== undefined && !LABELS.some((l) => l.name.toLowerCase() === name.toLowerCase())) {
      actions.push({ kind: 'delete', name: existing.name });
    }
  }
  const titles = new Set(milestones.map((m) => m.title));
  for (const milestone of MILESTONES) {
    if (!titles.has(milestone.title)) {
      actions.push({ kind: 'milestone', milestone });
    }
  }
  return actions;
}

/**
 * @param {Action} action
 * @returns {string}
 */
export function describeAction(action) {
  switch (action.kind) {
    case 'rename':
      return `rename label "${action.from}" → "${action.label.name}"`;
    case 'create':
      return `create label "${action.label.name}"`;
    case 'update':
      return `update label "${action.label.name}" (color ${action.label.color}, "${action.label.description}")`;
    case 'delete':
      return `delete label "${action.name}"`;
    case 'milestone':
      return `create milestone "${action.milestone.title}"`;
  }
}

/**
 * @param {string} path
 * @param {{ method?: string, body?: string }} [init]
 * @returns {Promise<any>}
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
  return response.status === 204 ? undefined : response.json();
}

/**
 * @param {string} path
 * @returns {Promise<any[]>}
 */
async function githubAll(path) {
  const all = [];
  for (let page = 1; ; page++) {
    const sep = path.includes('?') ? '&' : '?';
    /** @type {any[]} */
    const items = await github(`${path}${sep}per_page=100&page=${page}`);
    all.push(...items);
    if (items.length < 100) {
      return all;
    }
  }
}

/**
 * @param {string} repo
 * @param {Action} action
 * @returns {Promise<void>}
 */
async function apply(repo, action) {
  const { kind } = action;
  if (kind === 'rename' || kind === 'update') {
    const name = kind === 'rename' ? action.from : action.label.name;
    await github(`/repos/${repo}/labels/${encodeURIComponent(name)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        new_name: action.label.name,
        color: action.label.color,
        description: action.label.description,
      }),
    });
  } else if (kind === 'create') {
    await github(`/repos/${repo}/labels`, { method: 'POST', body: JSON.stringify(action.label) });
  } else if (kind === 'delete') {
    await github(`/repos/${repo}/labels/${encodeURIComponent(action.name)}`, { method: 'DELETE' });
  } else {
    await github(`/repos/${repo}/milestones`, { method: 'POST', body: JSON.stringify(action.milestone) });
  }
}

/**
 * Replaces the PR's title-derived labels with the ones its current title gives, leaving every other label alone.
 * @param {string} repo
 * @param {number} number
 * @returns {Promise<void>}
 */
async function labelPullRequest(repo, number) {
  /** @type {{ title: string, labels: { name: string }[] }} */
  const pr = await github(`/repos/${repo}/pulls/${number}`);
  const want = labelsForTitle(pr.title);
  const have = pr.labels.map((l) => l.name);
  for (const name of have.filter((n) => PR_TITLE_LABELS.includes(n) && !want.includes(n))) {
    await github(`/repos/${repo}/issues/${number}/labels/${encodeURIComponent(name)}`, { method: 'DELETE' });
  }
  const add = want.filter((n) => !have.includes(n));
  if (add.length > 0) {
    await github(`/repos/${repo}/issues/${number}/labels`, {
      method: 'POST',
      body: JSON.stringify({ labels: add }),
    });
  }
  process.stdout.write(`#${number} "${pr.title}": ${want.join(', ') || 'no labels'}\n`);
}

async function main() {
  const repo = process.env['GITHUB_REPOSITORY'] ?? 'giobiba/bookorbit-bot';
  const prAt = process.argv.indexOf('--pr');
  if (prAt !== -1) {
    await labelPullRequest(repo, Number(process.argv[prAt + 1]));
    return;
  }
  /** @type {Label[]} */
  const current = await githubAll(`/repos/${repo}/labels`);
  /** @type {Milestone[]} */
  const milestones = await githubAll(`/repos/${repo}/milestones?state=all`);
  const actions = planSync(current, milestones);
  const dryRun = process.argv.includes('--dry-run');
  for (const action of actions) {
    process.stdout.write(`${dryRun ? 'would ' : ''}${describeAction(action)}\n`);
    if (!dryRun) {
      await apply(repo, action);
    }
  }
  if (actions.length === 0) {
    process.stdout.write('Labels and milestones are up to date.\n');
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
