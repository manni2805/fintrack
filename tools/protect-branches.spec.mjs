import { describe, expect, it } from 'vitest';
import { checkBranch, currentBranch, PROTECTED_BRANCHES } from './protect-branches.mjs';

describe('checkBranch', () => {
  it('protects main and develop', () => {
    expect(PROTECTED_BRANCHES).toEqual(['main', 'develop']);
  });

  it.each(['main', 'develop'])('rejects a commit on %s with a clear message', (branch) => {
    const message = checkBranch(branch);
    expect(message).toContain(`Commits on "${branch}" are not allowed`);
    expect(message).toContain('git switch -c feature/<short-name>');
  });

  it.each(['feature/workspace', 'release/1.2.0', 'hotfix/1.2.1', 'develop-old', 'maintenance'])(
    'allows a commit on %s',
    (branch) => expect(checkBranch(branch)).toBeNull(),
  );

  it('allows a detached HEAD (no branch name)', () => {
    expect(checkBranch('')).toBeNull();
  });
});

describe('currentBranch', () => {
  it('returns the short name of the checked-out branch', () => {
    const run = () => ({ status: 0, stdout: 'feature/workspace\n' });
    expect(currentBranch(run)).toBe('feature/workspace');
  });

  it('returns an empty string for a detached HEAD', () => {
    const run = () => ({ status: 128, stdout: '' });
    expect(currentBranch(run)).toBe('');
  });

  it('asks git for the symbolic ref of HEAD', () => {
    const calls = [];
    currentBranch((command, args) => {
      calls.push([command, ...args]);
      return { status: 0, stdout: 'main\n' };
    });
    expect(calls).toEqual([['git', 'symbolic-ref', '--quiet', '--short', 'HEAD']]);
  });
});
