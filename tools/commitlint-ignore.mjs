// Decides which commit messages commitlint skips (commitlint.config.mjs).

// Dependabot writes "bump", but "Bump" for grouped updates across directories.
const DEPENDABOT_HEADER = /^(build|ci)\(deps(-dev)?\): [Bb]ump /;
const DEPENDABOT_SIGN_OFF = 'Signed-off-by: dependabot[bot] <support@github.com>';

/**
 * True for a commit written by Dependabot: its bodies have long link lines and its PRs are reviewed
 * by the owner. Both the header and the last line must match, so a pasted trailer in a normal commit
 * does not switch commitlint off.
 */
export function isDependabotCommit(message) {
  const lines = String(message).trimEnd().split(/\r?\n/);
  return DEPENDABOT_HEADER.test(lines[0]) && lines.at(-1) === DEPENDABOT_SIGN_OFF;
}
