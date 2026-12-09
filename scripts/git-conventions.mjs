// @ts-check
// Branch and commit conventions, shared by commitlint.config.js and the pre-push hook.
// The rules behind these lists are in CONTRIBUTING.md under "Git conventions".

export const TYPES = ['feat', 'fix', 'test', 'docs', 'refactor', 'chore', 'ci', 'build', 'perf', 'revert'];

export const SCOPES = ['bookorbit', 'commands', 'interactions', 'storage', 'shared', 'dev', 'deps'];

/** Branches opened before the conventions; remove each one once its PR merges. */
export const LEGACY_BRANCHES = ['test/log-capture-23'];

export const BRANCH_PATTERN = new RegExp(`^(${TYPES.join('|')})/\\d{5}-[a-z0-9]+(-[a-z0-9]+)*$`);

/**
 * Checks a branch name against `<type>/<00000>-<slug>`.
 * @param {string} name
 * @param {readonly string[]} legacy branches exempt from the pattern; LEGACY_BRANCHES unless a test passes its own
 * @returns {string | undefined} why the name is rejected, or undefined when it is fine
 */
export function checkBranchName(name, legacy = LEGACY_BRANCHES) {
  if (name === 'main') {
    return 'Do not push to main directly: open a PR from a branch.';
  }
  if (legacy.includes(name) || BRANCH_PATTERN.test(name)) {
    return undefined;
  }
  return (
    `Branch "${name}" does not match <type>/<00000>-<slug>, e.g. feat/00005-request-book.\n` +
    `Types: ${TYPES.join(', ')}. The number is the issue, zero-padded to 5 digits.`
  );
}
