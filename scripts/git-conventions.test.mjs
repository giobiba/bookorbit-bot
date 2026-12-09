// @ts-check
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { describe, it } from 'node:test';
import { fileURLToPath, URL } from 'node:url';

import lint from '@commitlint/lint';
import load from '@commitlint/load';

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
    'feat/logging-20',
  ]) {
    it(`accepts ${name}`, () => {
      assert.equal(checkBranchName(name), undefined);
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
      assert.match(checkBranchName(name) ?? '', /does not match/);
    });
  }

  it('rejects main with its own reason', () => {
    assert.match(checkBranchName('main') ?? '', /Do not push to main/);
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
    assert.equal(result.status, 0, result.stderr);
  });

  it('fails a bad branch and explains why', () => {
    const result = run(`refs/heads/x ${SHA} refs/heads/my-branch ${ZERO}\n`);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /<type>\/<00000>-<slug>/);
  });

  it('fails a push to main', () => {
    const result = run(`refs/heads/main ${SHA} refs/heads/main ${SHA}\n`);
    assert.equal(result.status, 1);
  });

  it('ignores branch deletions and tags', () => {
    const result = run(
      `(delete) ${ZERO} refs/heads/old-name ${SHA}\nrefs/tags/v1 ${SHA} refs/tags/v1 ${ZERO}\n`,
    );
    assert.equal(result.status, 0, result.stderr);
  });
});

describe('commitlint config', async () => {
  const config = await load({}, { cwd: ROOT });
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
      assert.equal(result.valid, true, JSON.stringify(result.errors));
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
      assert.equal(result.valid, false);
      assert.ok(
        result.errors.some((error) => error.name === rule),
        JSON.stringify(result.errors.map((error) => error.name)),
      );
    });
  }
});
