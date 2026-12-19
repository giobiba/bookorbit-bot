// @ts-check
// CI check for a PR's title and branch (.github/workflows/pr-conventions.yml). The title becomes the squash
// commit on main, so it must pass the same commitlint rules as a commit, counting the " (#N)" GitHub adds.
// Reads PR_TITLE, PR_BRANCH and PR_NUMBER from the environment.
import process from 'node:process';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';

import lint from '@commitlint/lint';
import load from '@commitlint/load';

import { checkBranchName } from './git-conventions.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/**
 * @param {{ title: string, branch: string, number: number }} pr
 * @returns {Promise<string[]>} every problem found; empty when the PR is fine
 */
export async function checkPullRequest({ title, branch, number }) {
  const problems = [];

  const dependabot = branch.startsWith('dependabot/');
  const config = await load({}, { cwd: ROOT });
  const rules = { ...config.rules };
  const headerMax = rules['header-max-length'];
  const suffix = ` (#${number})`;
  if (dependabot) {
    // Dependabot writes its own titles, and a group's ("... across 1 directory with 5 updates") can't be kept
    // under the limit. The other rules still apply.
    delete rules['header-max-length'];
  } else if (headerMax !== undefined && typeof headerMax[2] === 'number') {
    rules['header-max-length'] = [headerMax[0], headerMax[1], headerMax[2] - suffix.length];
  }
  const options = config.parserPreset ? { parserOpts: config.parserPreset.parserOpts } : {};
  const result = await lint(title, rules, /** @type {any} */ (options));
  for (const error of result.errors) {
    const note = error.name === 'header-max-length' ? ` (GitHub adds "${suffix}" when it squash-merges)` : '';
    problems.push(`Title: ${error.message}${note}.`);
  }

  // Dependabot names its own branches; CONTRIBUTING.md allows them.
  if (!dependabot) {
    const problem = checkBranchName(branch);
    if (problem !== undefined) problems.push(`Branch: ${problem}`);
  }

  return problems;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problems = await checkPullRequest({
    title: process.env.PR_TITLE ?? '',
    branch: process.env.PR_BRANCH ?? '',
    number: Number(process.env.PR_NUMBER ?? '0'),
  });
  if (problems.length > 0) {
    process.stderr.write(`${problems.join('\n')}\nSee "Git conventions" in CONTRIBUTING.md.\n`);
    process.exit(1);
  }
  process.stdout.write('PR title and branch follow the conventions.\n');
}
