import { describe, expect, it } from 'vitest';
import { isDependabotCommit } from './commitlint-ignore.mjs';

const SIGN_OFF = 'Signed-off-by: dependabot[bot] <support@github.com>';

const dependabotBody = [
  'Bumps the angular group with 2 updates: [@angular/core](https://github.com/angular/angular/tree/HEAD/packages/core) and [@angular/common](https://github.com/angular/angular/tree/HEAD/packages/common).',
  '',
  '---',
  'updated-dependencies:',
  '- dependency-name: "@angular/core"',
  '  dependency-version: 22.4.0',
  '  dependency-type: direct:production',
  '  update-type: version-update:semver-minor',
  '...',
  '',
  SIGN_OFF,
].join('\n');

describe('isDependabotCommit', () => {
  it.each([
    'build(deps): bump the angular group with 2 updates',
    'build(deps-dev): bump vitest from 5.1.2 to 5.2.0',
    'ci(deps): bump the actions group with 2 updates',
    // Grouped updates across directories are written with a capital B.
    'build(deps): Bump the images group across 2 directories with 2 updates',
  ])('ignores a real Dependabot message: %s', (header) => {
    expect(isDependabotCommit(`${header}\n\n${dependabotBody}\n`)).toBe(true);
  });

  it('accepts Windows line endings', () => {
    const message = `build(deps): bump rxjs from 7.8.2 to 7.8.3\n\n${dependabotBody}`;
    expect(isDependabotCommit(message.replace(/\n/g, '\r\n'))).toBe(true);
  });

  it('does not ignore a normal commit with a pasted Signed-off-by line', () => {
    const message = [
      'fix(api): handle an empty household list',
      '',
      `The body quotes the trailer: ${SIGN_OFF}`,
      '',
      'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>',
    ].join('\n');
    expect(isDependabotCommit(message)).toBe(false);
  });

  it('does not ignore a feat: header even with the Dependabot trailer as the last line', () => {
    expect(isDependabotCommit(`feat: bump everything\n\n${dependabotBody}`)).toBe(false);
  });

  it.each([
    ['a deps header without "bump "', `build(deps): update rxjs\n\n${dependabotBody}`],
    ['another scope', `build(web): bump rxjs from 7.8.2 to 7.8.3\n\n${dependabotBody}`],
    [
      'a trailer that is not the last line',
      `build(deps): bump rxjs from 7.8.2 to 7.8.3\n\n${dependabotBody}\nCo-Authored-By: someone`,
    ],
    [
      'a different sign-off address',
      `build(deps): bump rxjs from 7.8.2 to 7.8.3\n\nBody text here.\n\nSigned-off-by: dependabot[bot] <someone@example.com>`,
    ],
    ['no trailer at all', 'build(deps): bump rxjs from 7.8.2 to 7.8.3\n\nBody text here.'],
  ])('does not ignore %s', (_case, message) => {
    expect(isDependabotCommit(message)).toBe(false);
  });
});
