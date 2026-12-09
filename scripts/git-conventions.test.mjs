// @ts-check
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

import lint from '@commitlint/lint';
import load from '@commitlint/load';
import { beforeAll, describe, expect, it } from 'vitest';

import { checkBranchName } from './git-conventions.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SHA = 'a'.repeat(40);
const ZERO = '0'.repeat(40);

describe('checkBranchName', () => {
  for (const name of [
    'feat/00005-request-book',
    'fix/00003-search-timeout',
    'ci/00021-ci',
    'docs/00030-git-conventions',
  ]) {
    it(`accepts ${name}`, () => {
      expect(checkBranchName(name)).toBeUndefined();
    });
  }

  for (const name of [
    'feat/5-request-book',
    'feat/request-book-00005',
    'style/00005-format',
    'feat/00005-Request-Book',
    'feat/00005',
    'claude/project-scaffold-13',
  ]) {
    it(`rejects ${name}`, () => {
      expect(checkBranchName(name) ?? '').toMatch(/does not match/);
    });
  }

  it('accepts a legacy branch only while it is on the legacy list', () => {
    expect(checkBranchName('feat/old-name-7', ['feat/old-name-7'])).toBeUndefined();
    expect(checkBranchName('feat/old-name-7', [])).toMatch(/does not match/);
  });

  it('rejects main with its own reason', () => {
    expect(checkBranchName('main') ?? '').toMatch(/Do not push to main/);
  });
});

describe('pre-push hook', () => {
  /** @param {string} stdin */
  const run = (stdin) =>
    spawnSync(process.execPath, ['scripts/check-branch-name.mjs'], {
      cwd: ROOT,
      input: stdin,
      encoding: 'utf8',
    });

  it('passes a good branch', () => {
    const result = run(`refs/heads/x ${SHA} refs/heads/feat/00005-request-book ${ZERO}\n`);
    expect(result.status, result.stderr).toBe(0);
  });

  it('fails a bad branch and explains why', () => {
    const result = run(`refs/heads/x ${SHA} refs/heads/my-branch ${ZERO}\n`);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/<type>\/<00000>-<slug>/);
  });

  it('fails a push to main', () => {
    const result = run(`refs/heads/main ${SHA} refs/heads/main ${SHA}\n`);
    expect(result.status).toBe(1);
  });

  it('ignores branch deletions and tags', () => {
    const result = run(
      `(delete) ${ZERO} refs/heads/old-name ${SHA}\nrefs/tags/v1 ${SHA} refs/tags/v1 ${ZERO}\n`,
    );
    expect(result.status, result.stderr).toBe(0);
  });
});

describe('commitlint config', () => {
  /** @type {Awaited<ReturnType<typeof load>>} */
  let config;
  beforeAll(async () => {
    config = await load({}, { cwd: ROOT });
  });
  /** @param {string} message */
  const check = async (message) => {
    const options = config.parserPreset ? { parserOpts: config.parserPreset.parserOpts } : {};
    return lint(message, config.rules, /** @type {any} */ (options));
  };

  for (const message of [
    'feat(commands): add /library panel',
    'test: set up testing with Vitest',
    'ci: add PR title check',
    'build(deps): bump discord.js',
  ]) {
    it(`accepts "${message}"`, async () => {
      const result = await check(message);
      expect(result.valid, JSON.stringify(result.errors)).toBe(true);
    });
  }

  for (const [message, rule] of [
    ['Add book card embed to search', 'type-empty'],
    ['feat: Add book card embed', 'subject-case'],
    ['style: reformat files', 'type-enum'],
    ['feat(search): add book card', 'scope-enum'],
    [`feat: ${'x'.repeat(70)}`, 'header-max-length'],
  ]) {
    it(`rejects "${message.slice(0, 40)}" for ${rule}`, async () => {
      const result = await check(message);
      expect(result.valid).toBe(false);
      expect(result.errors.map((error) => error.name)).toContain(rule);
    });
  }
});
