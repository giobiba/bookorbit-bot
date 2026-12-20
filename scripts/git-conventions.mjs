// @ts-check
// Branch and commit conventions, shared by commitlint.config.js and the pre-push hook.
// The rules behind these lists are in CONTRIBUTING.md under "Git conventions".

export const TYPES = ['feat', 'fix', 'test', 'docs', 'refactor', 'chore', 'ci', 'build', 'perf', 'revert'];

export const SCOPES = [
  'bookorbit',
  'config',
  'commands',
  'interactions',
  'storage',
  'shared',
  'dev',
  'docker',
  'deps',
];

export const BRANCH_PATTERN = new RegExp(`^(${TYPES.join('|')})/\\d{5}-[a-z0-9]+(-[a-z0-9]+)*$`);

/**
 * Checks a branch name against `<type>/<00000>-<slug>`.
 * @param {string} name
 * @returns {string | undefined} why the name is rejected, or undefined when it is fine
 */
export function checkBranchName(name) {
  if (name === 'main') {
    return 'Do not push to main directly: open a PR from a branch.';
  }
  if (BRANCH_PATTERN.test(name)) {
    return undefined;
  }
  return (
    `Branch "${name}" does not match <type>/<00000>-<slug>, e.g. feat/00005-request-book.\n` +
    `Types: ${TYPES.join(', ')}. The number is the issue, zero-padded to 5 digits.`
  );
}
