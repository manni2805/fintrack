import { type FieldError, passwordLengthError } from '@fintrack/shared';
import type { CommonPasswordCheck } from './common-passwords.js';

/**
 * The password policy of ADR 0012 for new passwords: 12 to 128 code points of the NFC form, any
 * Unicode, no composition rules, not on the list of common passwords. Sign-in never applies it.
 * Returns the field error for `password`, or `null` if the password is acceptable.
 */
export function passwordPolicyError(
  password: string,
  common: CommonPasswordCheck,
): FieldError | null {
  const lengthError = passwordLengthError(password);
  if (lengthError !== null) return lengthError;
  if (common.isCommon(password)) return { code: 'PASSWORD_TOO_COMMON', params: {} };
  return null;
}
