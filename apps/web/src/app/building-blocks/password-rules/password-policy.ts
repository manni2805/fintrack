// FinTrack's password rules (CLAUDE.md rule 8, ADR 0012): 12 to 128 characters, any Unicode,
// not on the list of common passwords, no composition rules. The API is the authority; the web
// app checks the same rules only to guide the user while typing. The limits and the way characters
// are counted (code points of the NFC form) come from packages/shared, as the API's do.
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordLength } from '@fintrack/shared';

export { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordLength };

/** Which rules a password meets. */
export interface PasswordCheck {
  /** 12 to 128 characters. */
  length: boolean;
  /** Not a common password; only once the check said so. */
  notCommon: boolean;
  /** Every rule is met. */
  ok: boolean;
}

/**
 * Checks a password against the rules. `common` is the result of the common-password check (the
 * auth slice owns the list): `true` for a common password, `false` for one that is not, `null`
 * while it has not been checked – then the rule counts as not met yet.
 */
export function checkPassword(password: string, common: boolean | null): PasswordCheck {
  const length = passwordLength(password);
  const lengthOk = length >= PASSWORD_MIN_LENGTH && length <= PASSWORD_MAX_LENGTH;
  const notCommon = password !== '' && common === false;
  return { length: lengthOk, notCommon, ok: lengthOk && notCommon };
}
