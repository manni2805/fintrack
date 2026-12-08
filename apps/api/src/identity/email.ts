/**
 * Normalisation of e-mail addresses before they are stored or looked up (ADR 0010): surrounding
 * white space removed and Unicode NFC. The case is kept; `app_user.email` is `citext`, so the
 * database compares without regard to case. Anything that is not a string is left for the DTO
 * validation to reject.
 */
export function normalizeEmail(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().normalize('NFC') : value;
}
