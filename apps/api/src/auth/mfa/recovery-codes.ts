import { randomBytes } from 'node:crypto';
import { sha256 } from '../session/tokens.js';

const CODE_COUNT = 10;
/** 16 characters of 5 random bits: far too many to guess, so a fast hash stores them (ADR 0024). */
const CODE_LENGTH = 16;
const GROUP = /.{4}/g;
/** Crockford's Base32: without I, L, O and U, because people copy these codes from paper. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CANONICAL = new RegExp(`^[${ALPHABET}]{${CODE_LENGTH}}$`);

/** Ten new recovery codes as shown to the user, once: `ABCD-EFGH-JKMN-PQRS`. */
export function newRecoveryCodes(): string[] {
  return Array.from({ length: CODE_COUNT }, () => {
    // 32 characters: the lower 5 bits of a random byte choose one, each with the same probability.
    const code = Array.from(randomBytes(CODE_LENGTH), (byte) => ALPHABET.charAt(byte & 31)).join(
      '',
    );
    return code.match(GROUP)?.join('-') ?? code;
  });
}

/**
 * The stored form of a typed recovery code, the hash of its canonical form, or `null` if the text
 * cannot be one. Case, spaces and any kind of dash do not matter, and what is easily misread counts
 * as the digit it looks like: O as 0, I and L as 1.
 */
export function recoveryCodeHash(typed: string): Buffer | null {
  const code = typed
    .replace(/[\s\p{Pd}]/gu, '')
    .toUpperCase()
    .replaceAll('O', '0')
    .replace(/[IL]/g, '1');
  return CANONICAL.test(code) ? sha256(code) : null;
}
