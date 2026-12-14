import { randomBytes } from 'node:crypto';
import { normalizePassword } from '@fintrack/shared';
import { type Algorithm, hash, parseOptions, verify } from '@node-rs/argon2';
import type { Pepper, PepperConfig } from '../../config/app-config.js';

export interface Argon2Params {
  /** Memory in KiB. */
  memoryCost: number;
  /** Passes over the memory. */
  timeCost: number;
  /** Lanes; each lane runs on its own thread. */
  parallelism: number;
  /** Length of the raw hash in bytes. */
  outputLen: number;
}

/**
 * Argon2id parameters of new hashes (ADR 0012): 64 MiB, 3 passes, 1 lane – the "second recommended
 * option" of RFC 9106 with one lane, well above the OWASP minimum (19 MiB, t = 2, p = 1).
 *
 * Measured on 2026-12-08 with @node-rs/argon2 2.2.2 and Node.js 26.13.1 on a laptop (Intel
 * i5-11300H), median of 7 hashes:
 *
 * | Parameters          | Windows, host | API image (Alpine, Docker) |
 * | ------------------- | ------------- | -------------------------- |
 * | 19 MiB, t=2 (OWASP) | 9 ms          | 12 ms                      |
 * | 64 MiB, t=2         | 57 ms         | 49 ms                      |
 * | 64 MiB, t=3         | 114 ms        | 68 ms                      |
 * | 128 MiB, t=3        | 166 ms        | 146 ms                     |
 * | 256 MiB, t=2        | 270 ms        | 220 ms                     |
 *
 * 64 MiB / t=3 keeps a sign-in near 0.1 s on a laptop-class CPU and leaves a factor of about four
 * for slower home-lab hardware (e.g. a Raspberry Pi) before the 500 ms target of ADR 0012 is
 * reached. More memory would buy little more against GPUs but multiplies the RAM a burst of
 * sign-ins needs: Node runs the hashes on its libuv thread pool (4 threads by default), so at most
 * 4 × 64 MiB = 256 MiB are in use at once. The parameters are stored in every encoded hash; a
 * change here rehashes each password at its next sign-in.
 */
export const ARGON2_PARAMS: Readonly<Argon2Params> = {
  memoryCost: 64 * 1024,
  timeCost: 3,
  parallelism: 1,
  outputLen: 32,
};

/** `Algorithm.Argon2id`; the package exports it as a `const enum`, which isolated modules cannot use. */
const ARGON2ID = 2 as Algorithm;

export interface StoredPassword {
  /** The encoded Argon2 hash (PHC string). */
  hash: string;
  /** Id of the pepper the hash was made with. */
  pepperId: number;
}

export interface VerifyResult {
  valid: boolean;
  /** The hash uses the previous pepper or outdated parameters: hash the password again. */
  needsRehash: boolean;
  /** The hash names a pepper id that is neither current nor previous; only a reset helps. */
  unknownPepper?: true;
  /** The account has no password (ADR 0024). */
  noPassword?: true;
}

/**
 * Argon2id with a random 16-byte salt per hash and the pepper as Argon2's `secret` (ADR 0012).
 * Passwords are normalised to NFC first, so the same characters always give the same hash.
 */
export class PasswordHasher {
  private dummyHash: Promise<string> | undefined;

  constructor(
    private readonly pepper: PepperConfig,
    private readonly params: Readonly<Argon2Params> = ARGON2_PARAMS,
  ) {}

  /** Hashes with the current pepper and parameters; the salt comes from the library (16 bytes). */
  async hash(password: string): Promise<StoredPassword> {
    return {
      hash: await hash(normalizePassword(password), this.options(this.pepper)),
      pepperId: this.pepper.id,
    };
  }

  /** `stored` null – an account without a password – is as slow as a real check and never valid. */
  async verify(stored: StoredPassword | null, password: string): Promise<VerifyResult> {
    if (stored === null) {
      await this.verifyDummy(password);
      return { valid: false, needsRehash: false, noPassword: true };
    }
    const pepper = this.pepperById(stored.pepperId);
    if (pepper === undefined) {
      // Same work as a real check, so the answer takes as long as for any other account.
      await this.verifyDummy(password);
      return { valid: false, needsRehash: false, unknownPepper: true };
    }
    let valid: boolean;
    try {
      valid = await verify(stored.hash, normalizePassword(password), this.options(pepper));
    } catch {
      return { valid: false, needsRehash: false };
    }
    return { valid, needsRehash: valid && this.needsRehash(stored) };
  }

  /**
   * True if a hash was made with another pepper than the current one or with other parameters
   * than the current ones.
   */
  needsRehash(stored: StoredPassword): boolean {
    if (stored.pepperId !== this.pepper.id) return true;
    try {
      const options = parseOptions(stored.hash);
      return (
        options.algorithm !== ARGON2ID ||
        options.memoryCost !== this.params.memoryCost ||
        options.timeCost !== this.params.timeCost ||
        options.parallelism !== this.params.parallelism ||
        options.outputLen !== this.params.outputLen
      );
    } catch {
      return true;
    }
  }

  /**
   * Verifies against a hash of a random password: as slow as a real check and always false. Used
   * for unknown e-mail addresses, so that the response time does not reveal whether an account
   * exists (ADR 0012).
   */
  async verifyDummy(password: string): Promise<false> {
    this.dummyHash ??= hash(randomBytes(32).toString('base64url'), this.options(this.pepper));
    try {
      await verify(await this.dummyHash, normalizePassword(password), this.options(this.pepper));
    } catch {
      // A failure is as good as a mismatch here.
    }
    return false;
  }

  private pepperById(id: number): Pepper | undefined {
    if (id === this.pepper.id) return this.pepper;
    if (id === this.pepper.previous?.id) return this.pepper.previous;
    return undefined;
  }

  private options(pepper: Pepper) {
    return {
      algorithm: ARGON2ID,
      ...this.params,
      secret: Buffer.from(pepper.value, 'utf8'),
    };
  }
}
