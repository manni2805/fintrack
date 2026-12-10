import type { FieldError } from './problem.js';

/**
 * Password length rules of ADR 0012, shared by the API (which enforces them) and the web app
 * (which shows them as a checklist). Any Unicode is allowed and there are no composition rules.
 */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

/**
 * Passwords are normalised to Unicode NFC before they are counted, hashed or compared, so the same
 * characters typed on different keyboards or systems (composed `é` or `e` plus a combining accent)
 * are the same password.
 */
export function normalizePassword(password: string): string {
  return password.normalize('NFC');
}

/** Length in Unicode code points of the NFC form – not UTF-16 units, so `🔑` counts once. */
export function passwordLength(password: string): number {
  // The string iterator yields code points; `length` would count UTF-16 units.
  return Array.from(normalizePassword(password)).length;
}

/** Field error of `PUT /api/auth/password` (B25) when the current password is wrong. */
export const CURRENT_PASSWORD_INCORRECT = 'CURRENT_PASSWORD_INCORRECT';

/** `PASSWORD_TOO_SHORT` / `PASSWORD_TOO_LONG` with the bound, or `null` if the length is fine. */
export function passwordLengthError(password: string): FieldError | null {
  const length = passwordLength(password);
  if (length < PASSWORD_MIN_LENGTH) {
    return { code: 'PASSWORD_TOO_SHORT', params: { min: PASSWORD_MIN_LENGTH } };
  }
  if (length > PASSWORD_MAX_LENGTH) {
    return { code: 'PASSWORD_TOO_LONG', params: { max: PASSWORD_MAX_LENGTH } };
  }
  return null;
}
