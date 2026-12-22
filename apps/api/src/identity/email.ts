import { isEmail } from 'class-validator';

/**
 * Normalisation of e-mail addresses before they are stored or looked up (ADR 0010): surrounding
 * white space removed and Unicode NFC. The case is kept; `app_user.email` is `citext`, so the
 * database compares without regard to case. Anything that is not a string is left for the DTO
 * validation to reject.
 */
export function normalizeEmail(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().normalize('NFC') : value;
}

/** White space, control characters and characters without a visible shape. */
const BLANK_OR_INVISIBLE = /[\s\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/u;

/**
 * Whether FinTrack may store the address or send mail to it: an e-mail address without white space,
 * control characters and invisible characters. `isEmail()` accepts them in places, but nodemailer
 * then sends the mail to another address than the stored one: `vic<U+2003>tim@…` goes to `tim@…`,
 * and a zero width space disappears from a domain. A normal space in a quoted local part
 * (`"a b"@example.org`) would arrive, but is refused as well: one simple rule, and hardly anyone has
 * such an address. Not for finding an account, where a malformed address is an unknown one.
 */
export function isNewEmail(value: unknown): boolean {
  return isEmail(value) && !BLANK_OR_INVISIBLE.test(value as string);
}
