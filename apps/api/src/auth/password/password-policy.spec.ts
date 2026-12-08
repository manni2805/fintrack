import { describe, expect, it } from 'vitest';
import { CommonPasswordList } from './common-passwords.js';
import { passwordPolicyError } from './password-policy.js';

const common = CommonPasswordList.fromText('passwordpassword\nqwertyuiopasdf');

describe('passwordPolicyError (ADR 0012)', () => {
  it('accepts a long enough password that is not on the list', () => {
    expect(passwordPolicyError('a quiet morning by the lake', common)).toBeNull();
  });

  it('rejects a password on the list of common passwords', () => {
    expect(passwordPolicyError('PasswordPassword', common)).toEqual({
      code: 'PASSWORD_TOO_COMMON',
      params: {},
    });
  });

  it('checks the length first', () => {
    expect(passwordPolicyError('short', common)).toEqual({
      code: 'PASSWORD_TOO_SHORT',
      params: { min: 12 },
    });
    expect(passwordPolicyError('x'.repeat(129), common)).toEqual({
      code: 'PASSWORD_TOO_LONG',
      params: { max: 128 },
    });
  });

  it('has no composition rules', () => {
    expect(passwordPolicyError('aaaaaaaaaaaa', common)).toBeNull();
  });
});
