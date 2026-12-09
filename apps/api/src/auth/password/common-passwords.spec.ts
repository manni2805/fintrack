import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@fintrack/shared';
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
});

describe('the bundled list', () => {
  const text = readFileSync(BUNDLED_COMMON_PASSWORDS_FILE, 'utf8');
  const entries = text.split('\n').filter((line) => line !== '' && !line.startsWith('#'));
  const bundled = loadCommonPasswords(BUNDLED_COMMON_PASSWORDS_FILE);

  it('holds the filtered SecLists entries', () => {
    expect(bundled.size).toBeGreaterThan(1_000);
    expect(bundled.size).toBe(entries.length);
  });

  it('refuses well-known long passwords in any case', () => {
    for (const password of ['1qaz2wsx3edc', 'QwertyUiopAsdfg', 'peanutbutter', 'Apfelkuchen1']) {
      expect(bundled.isCommon(password), password).toBe(true);
    }
  });

  it('holds only entries the policy could otherwise accept, stored normalised', () => {
    for (const entry of entries) {
      expect([...entry].length, entry).toBeGreaterThanOrEqual(PASSWORD_MIN_LENGTH);
      expect([...entry].length, entry).toBeLessThanOrEqual(PASSWORD_MAX_LENGTH);
      expect(entry, entry).toBe(entry.normalize('NFC').toLowerCase().trim());
      expect(entry, entry).not.toContain('@');
    }
  });

  it('names its source and ships its license', () => {
    expect(text).toContain('danielmiessler/SecLists');
    expect(existsSync(join(dirname(BUNDLED_COMMON_PASSWORDS_FILE), 'LICENSE-SecLists.txt'))).toBe(
      true,
    );
  });
});
