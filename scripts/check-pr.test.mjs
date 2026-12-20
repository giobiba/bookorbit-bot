// @ts-check
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

import { describe, expect, it } from 'vitest';

import { checkPullRequest } from './check-pr.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const GOOD = { title: 'ci: add GitHub Actions checks', branch: 'ci/00021-ci', number: 58 };

describe('checkPullRequest', () => {
  it('passes a conventional title on a well-named branch', async () => {
    expect(await checkPullRequest(GOOD)).toEqual([]);
  });

  it('passes Dependabot PRs, whose branches skip the naming rule', async () => {
    for (const title of ['build(deps): bump discord.js', 'ci(deps): bump actions/checkout from 5 to 6']) {
      const pr = { title, branch: 'dependabot/npm_and_yarn/discord.js-14.29.0', number: 60 };
      expect(await checkPullRequest(pr)).toEqual([]);
    }
  });

  it('lets Dependabot titles run past the length limit', async () => {
    const title = `build(deps): bump the minor-and-patch group across 1 directory with ${'5 updates, '.repeat(12)}5 updates`;
    expect(title.length).toBeGreaterThan(128);
    const branch = 'dependabot/npm_and_yarn/minor-and-patch-80d95914b1';
    expect(await checkPullRequest({ title, branch, number: 73 })).toEqual([]);
    expect((await checkPullRequest({ ...GOOD, title, number: 73 })).join('\n')).toMatch(
      /header must not be longer/,
    );
  });

  it('still checks the rest of a Dependabot title', async () => {
    const branch = 'dependabot/npm_and_yarn/typescript-7.0.2';
    const problems = await checkPullRequest({
      title: 'build(deps-dev): bump typescript',
      branch,
      number: 68,
    });
    expect(problems.join('\n')).toMatch(/scope must be one of/);
  });

  for (const [title, why] of [
    ['Add CI', /type may not be empty/],
    ['feat: Add the panel', /subject must not be/],
    ['style: reformat', /type must be one of/],
    ['feat(search): add book card', /scope must be one of/],
  ]) {
    it(`rejects the title "${title}"`, async () => {
      const problems = await checkPullRequest({ ...GOOD, title: String(title) });
      expect(problems.join('\n')).toMatch(why);
      expect(problems.every((p) => p.startsWith('Title: '))).toBe(true);
    });
  }

  it('counts the " (#N)" GitHub adds against the 128-character header limit', async () => {
    const title = `feat: ${'x'.repeat(128 - 'feat: '.length)}`; // exactly 128: fine as a commit
    expect(title).toHaveLength(128);
    const problems = await checkPullRequest({ ...GOOD, title, number: 123 });
    expect(problems.join('\n')).toMatch(/header must not be longer than 121 characters.*\(#123\)/);

    const fits = `feat: ${'x'.repeat(121 - 'feat: '.length)}`;
    expect(await checkPullRequest({ ...GOOD, title: fits, number: 123 })).toEqual([]);
  });

  it('rejects a badly named branch', async () => {
    const problems = await checkPullRequest({ ...GOOD, branch: 'claude/set-up-ci' });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^Branch: .*does not match <type>\/<00000>-<slug>/);
  });

  it('reports a bad title and a bad branch together', async () => {
    const problems = await checkPullRequest({ title: 'Set up CI', branch: 'my-branch', number: 1 });
    expect(problems.some((p) => p.startsWith('Title: '))).toBe(true);
    expect(problems.some((p) => p.startsWith('Branch: '))).toBe(true);
  });
});

describe('check-pr.mjs in CI', () => {
  /** @param {Record<string, string>} env */
  const run = (env) =>
    spawnSync(process.execPath, ['scripts/check-pr.mjs'], {
      cwd: ROOT,
      env: { ...process.env, ...env },
      encoding: 'utf8',
    });

  it('exits 0 for a good PR', () => {
    const result = run({ PR_TITLE: GOOD.title, PR_BRANCH: GOOD.branch, PR_NUMBER: '58' });
    expect(result.status, result.stderr).toBe(0);
  });

  it('exits 1 and explains a bad PR', () => {
    const result = run({ PR_TITLE: 'Set up CI', PR_BRANCH: 'my-branch', PR_NUMBER: '58' });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/^Title: /m);
    expect(result.stderr).toMatch(/^Branch: /m);
    expect(result.stderr).toMatch(/CONTRIBUTING\.md/);
  });

  it('treats the title as plain text, never as shell', () => {
    const result = run({
      PR_TITLE: 'fix: handle $(echo pwned) and `id`',
      PR_BRANCH: GOOD.branch,
      PR_NUMBER: '58',
    });
    expect(result.status, result.stderr).toBe(0);
  });
});
