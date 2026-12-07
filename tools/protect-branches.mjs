// pre-commit hook: rejects commits on the protected branches main and develop (CLAUDE.md rule 1).
// Work happens on feature/*, release/x.y.z and hotfix/x.y.z and reaches main and develop only
// through pull requests. Usage: `node tools/protect-branches.mjs` (exit code 1 on a protected branch).

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROTECTED_BRANCHES = ['main', 'develop'];

/** An error message if committing on `branch` is not allowed, otherwise null. */
export function checkBranch(branch) {
  if (!PROTECTED_BRANCHES.includes(branch)) return null;
  return [
    `Commits on "${branch}" are not allowed (CLAUDE.md rule 1, Git Flow).`,
    'Move your changes to a work branch and open a pull request:',
    '  git switch -c feature/<short-name>',
  ].join('\n');
}

const runGit = (command, args) => spawnSync(command, args, { encoding: 'utf8' });

/** The short name of the checked-out branch, or an empty string for a detached HEAD. */
export function currentBranch(run = runGit) {
  const result = run('git', ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  return result.status === 0 ? String(result.stdout).trim() : '';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const message = checkBranch(currentBranch());
  if (message) {
    console.error(message);
    process.exit(1);
  }
}
