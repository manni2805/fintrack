import { randomBytes } from 'node:crypto';
import { sha256 } from '../session/tokens.js';
import { base32 } from './base32.js';

const CODE_COUNT = 10;
/** 80 random bits: far too many to guess, so a fast hash is enough to store them (ADR 0024). */
const CODE_BYTES = 10;
const GROUP_LENGTH = 4;

/** Ten new recovery codes as shown to the user, once: `ABCD-EFGH-IJKL-MNOP`. */
export function newRecoveryCodes(): string[] {
  return Array.from({ length: CODE_COUNT }, () => {
    const text = base32(randomBytes(CODE_BYTES));
    return text.match(new RegExp(`.{${GROUP_LENGTH}}`, 'g'))?.join('-') ?? text;
  });
}

/**
 * The stored form of a typed recovery code, or `null` if the text cannot be one. Case, spaces and
 * any kind of dash do not matter. Base32 has no 0 and no 1, so these can only be a misread O and I.
 */
export function recoveryCodeHash(typed: string): Buffer | null {
  const code = typed
    .replace(/[\s\p{Pd}]/gu, '')
    .toUpperCase()
    .replaceAll('0', 'O')
    .replaceAll('1', 'I');
  return /^[A-Z2-7]{16}$/.test(code) ? sha256(code) : null;
}
