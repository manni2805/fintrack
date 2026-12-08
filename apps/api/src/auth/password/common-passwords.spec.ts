import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BUNDLED_COMMON_PASSWORDS_FILE,
  CommonPasswordList,
  loadCommonPasswords,
} from './common-passwords.js';

const FIXTURE = fileURLToPath(
  new URL('../../../test/fixtures/common-passwords.txt', import.meta.url),
);

describe('CommonPasswordList', () => {
  const list = CommonPasswordList.fromText(
    ['# comment', '', 'passwordpassword', '  qwertyuiopasdf  ', 'Ünïcödé123456', 'abc'].join('\n'),
  );

  it('ignores comments, blank lines and surrounding white space', () => {
    expect(list.size).toBe(4);
    expect(list.isCommon('qwertyuiopasdf')).toBe(true);
    expect(list.isCommon('# comment')).toBe(false);
  });

  it('matches without regard to case', () => {
    expect(list.isCommon('PasswordPassword')).toBe(true);
    expect(list.isCommon('PASSWORDPASSWORD')).toBe(true);
  });

  it('matches the NFC form of the password and of the entry', () => {
    expect(list.isCommon('Ünïcödé123456')).toBe(true);
  });

  it('does not match parts of a password', () => {
    expect(list.isCommon('passwordpassword!')).toBe(false);
  });

  it('reads a CRLF file', () => {
    expect(CommonPasswordList.fromText('first-entry-one\r\nsecond-entry-two\r\n').size).toBe(2);
  });

  it('loads a list file', () => {
    const fixture = loadCommonPasswords(FIXTURE);
    expect(fixture.size).toBeGreaterThan(0);
    expect(fixture.isCommon('passwordpassword')).toBe(true);
  });

  it('bundles a list file that can be read (a placeholder until the real list is added)', () => {
    expect(() => loadCommonPasswords(BUNDLED_COMMON_PASSWORDS_FILE)).not.toThrow();
  });
});
