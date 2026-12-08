// FinTrack's password rules (CLAUDE.md rule 8, ADR 0012): 12 to 128 characters, any Unicode,
// not on the list of common passwords, no composition rules. The API is the authority; the web
// app checks the same rules only to guide the user while typing.
//
// TODO(auth slice, first API that validates passwords): move the limits to `packages/shared`, so
// that the API's DTO validation and the web app use the same numbers.

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

/** Characters as people count them: Unicode code points, so "🔑" is one character, not two. */
export function passwordLength(password: string): number {
  return [...password].length;
}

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
