import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import type { Pepper, PepperConfig } from '../../config/app-config.js';
import { TOTP_SECRET_BYTES } from './totp.js';

/** What a secret is stored for: the active authenticator, or the one that shall replace it. */
export type SecretPurpose = 'factor' | 'replacement';

export interface StoredSecret {
  /** Nonce (12 bytes), ciphertext (20) and authentication tag (16). */
  ciphertext: Buffer;
  /** Id of the pepper the key was derived from. */
  pepperId: number;
}

export interface DecryptedSecret {
  secret: Buffer;
  /** Encrypted with the previous pepper: store it again with the current one. */
  needsReencryption: boolean;
}

const ALGORITHM = 'aes-256-gcm';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const STORED_BYTES = NONCE_BYTES + TOTP_SECRET_BYTES + TAG_BYTES;
/** Separates this key from everything else derived from the pepper. Changing it loses all secrets. */
const KEY_CONTEXT = 'fintrack totp secret v1';

/**
 * Encrypts TOTP secrets at rest (ADR 0024). Unlike a password, the secret must be readable again
 * to check a code; the key comes from the pepper, which is not in the database, so a database
 * backup alone does not reveal it. User id and purpose are authenticated: a value copied to another
 * user's row does not decrypt.
 */
export class TotpSecretCipher {
  private readonly keys = new Map<number, Buffer>();

  constructor(private readonly pepper: PepperConfig) {
    this.addKey(pepper);
    if (pepper.previous !== null) this.addKey(pepper.previous);
  }

  encrypt(secret: Buffer, userId: string, purpose: SecretPurpose): StoredSecret {
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.keyOf(this.pepper.id), nonce);
    cipher.setAAD(associatedData(userId, purpose));
    const ciphertext = Buffer.concat([
      nonce,
      cipher.update(secret),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
    return { ciphertext, pepperId: this.pepper.id };
  }

  /** The secret, or `null` if it cannot be read: unknown pepper, other user, or changed data. */
  decrypt(stored: StoredSecret, userId: string, purpose: SecretPurpose): DecryptedSecret | null {
    const key = this.keys.get(stored.pepperId);
    const { ciphertext } = stored;
    if (key === undefined || ciphertext.length !== STORED_BYTES) return null;
    const decipher = createDecipheriv(ALGORITHM, key, ciphertext.subarray(0, NONCE_BYTES), {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(associatedData(userId, purpose));
    decipher.setAuthTag(ciphertext.subarray(-TAG_BYTES));
    try {
      const secret = Buffer.concat([
        decipher.update(ciphertext.subarray(NONCE_BYTES, -TAG_BYTES)),
        decipher.final(),
      ]);
      return { secret, needsReencryption: stored.pepperId !== this.pepper.id };
    } catch {
      return null;
    }
  }

  private addKey(pepper: Pepper): void {
    const key = hkdfSync('sha256', pepper.value, Buffer.alloc(0), KEY_CONTEXT, 32);
    this.keys.set(pepper.id, Buffer.from(key));
  }

  private keyOf(pepperId: number): Buffer {
    const key = this.keys.get(pepperId);
    if (key === undefined) throw new Error('No key for the current pepper');
    return key;
  }
}

const associatedData = (userId: string, purpose: SecretPurpose): Buffer =>
  Buffer.from(`${userId}\u0000${purpose}`, 'utf8');
