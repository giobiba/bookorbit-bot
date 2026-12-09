// @ts-check
// pre-push hook: rejects pushes to branches that break the naming convention, and to main.
// Git passes one line per pushed ref on stdin: <local ref> <local sha> <remote ref> <remote sha>.
import { readFileSync } from 'node:fs';
import process from 'node:process';

import { checkBranchName } from './git-conventions.mjs';

const ZERO_SHA = /^0+$/;
const problems = [];

for (const line of readFileSync(0, 'utf8').split('\n')) {
  const [, localSha, remoteRef] = line.trim().split(/\s+/);
  // Deleting a remote branch, or pushing a tag, is not checked.
  if (remoteRef === undefined || !remoteRef.startsWith('refs/heads/') || ZERO_SHA.test(localSha ?? '')) {
    continue;
  }
  const problem = checkBranchName(remoteRef.slice('refs/heads/'.length));
  if (problem !== undefined) {
    problems.push(problem);
  }
}

if (problems.length > 0) {
  process.stderr.write(`${problems.join('\n')}\nSee "Git conventions" in CONTRIBUTING.md.\n`);
  process.exit(1);
}
