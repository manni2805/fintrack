import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource, type EntityManager, IsNull, Not } from 'typeorm';
import { CLOCK, type Clock } from '../../common/clock.js';
import { uuidv7 } from '../../common/uuid.js';
import { UserRecoveryCode } from '../../identity/user-recovery-code.entity.js';
import { UserTotp } from '../../identity/user-totp.entity.js';
import { base32 } from './base32.js';
import { newRecoveryCodes, recoveryCodeHash } from './recovery-codes.js';
import { removeSecondFactor } from './remove-second-factor.js';
import { acceptedStep, looksLikeTotp, newTotpSecret, otpauthUri } from './totp.js';
import { type SecretPurpose, type StoredSecret, TotpSecretCipher } from './totp-secret-cipher.js';

/** An enrolment must be confirmed within one hour; the clean-up deletes it afterwards. */
export const UNCONFIRMED_LIFETIME_MS = 60 * 60 * 1000;

/** What the user needs to set up an authenticator app; returned once, never stored readable. */
export interface TotpEnrolment {
  /** Base32, for typing it in. */
  secret: string;
  /** For the QR code. */
  otpauthUri: string;
}

/** Why a code was refused; only in the audit log, the answer is always the same. */
export type CodeFailure = 'wrong_code' | 'unreadable_secret';

export type VerifyCodeResult =
  | { ok: true; method: 'totp' }
  | { ok: true; method: 'recoveryCode'; recoveryCodesLeft: number }
  | { ok: false; reason: CodeFailure };

export type ConfirmEnrolmentResult =
  { ok: true; recoveryCodes: string[] } | { ok: false; reason: CodeFailure | 'expired' };

/**
 * Stores and checks the second factor of a user: one authenticator and ten recovery codes
 * (ADR 0024). It knows nothing about sessions, limits or the audit log. Methods with a `manager` run
 * in the caller's transaction; single use does not depend on it, because every code is taken
 * with a conditional UPDATE.
 */
@Injectable()
export class SecondFactorService {
  private readonly logger = new Logger('SecondFactor');

  constructor(
    private readonly dataSource: DataSource,
    private readonly cipher: TotpSecretCipher,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Since when the user has a second factor and how many recovery codes are left, or `null`. */
  async status(
    userId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<{ enabledAt: Date; recoveryCodesLeft: number } | null> {
    const row = await manager.findOneBy(UserTotp, { userId });
    if (row === null || row.confirmedAt === null) return null;
    const recoveryCodesLeft = await manager.countBy(UserRecoveryCode, { userId, usedAt: IsNull() });
    return { enabledAt: row.confirmedAt, recoveryCodesLeft };
  }

  /**
   * Starts or restarts an enrolment; it replaces an unconfirmed one. `null` if the user already has
   * a confirmed authenticator, which this never touches.
   */
  async beginEnrolment(
    user: { id: string; email: string },
    manager: EntityManager,
  ): Promise<TotpEnrolment | null> {
    const secret = newTotpSecret();
    const stored = this.cipher.encrypt(secret, user.id, 'factor');
    const rows = (await manager.query(
      `INSERT INTO user_totp (user_id, secret, secret_pepper_id, created_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id) DO UPDATE
         SET secret = excluded.secret, secret_pepper_id = excluded.secret_pepper_id,
             created_at = excluded.created_at
         WHERE user_totp.confirmed_at IS NULL
       RETURNING user_id`,
      [user.id, stored.ciphertext, stored.pepperId, this.clock.now()],
    )) as unknown[];
    if (rows.length === 0) return null;
    return { secret: base32(secret), otpauthUri: otpauthUri(secret, user.email) };
  }

  /** The first right code turns the enrolment into the second factor and makes recovery codes. */
  async confirmEnrolment(
    userId: string,
    code: string,
    manager: EntityManager,
  ): Promise<ConfirmEnrolmentResult> {
    const now = this.clock.now();
    const row = await this.lockRow(userId, manager);
    if (row === null || row.confirmedAt !== null || isStale(row.createdAt, now)) {
      return { ok: false, reason: 'expired' };
    }
    const stored = { ciphertext: row.secret, pepperId: row.secretPepperId };
    const decrypted = this.decrypt(stored, row.userId, 'factor');
    if (decrypted === null) return { ok: false, reason: 'unreadable_secret' };
    const step = acceptedStep(decrypted.secret, withoutSeparators(code), now, null);
    if (step === null) return { ok: false, reason: 'wrong_code' };
    await manager.query(
      `UPDATE user_totp SET confirmed_at = $2, last_step = $3
        WHERE user_id = $1 AND confirmed_at IS NULL`,
      [userId, now, step],
    );
    return { ok: true, recoveryCodes: await this.replaceRecoveryCodes(userId, manager) };
  }

  /** Checks a code of the authenticator or a recovery code and uses it up. */
  async verify(userId: string, code: string, manager: EntityManager): Promise<VerifyCodeResult> {
    const row = await this.lockRow(userId, manager);
    if (row === null || row.confirmedAt === null) return { ok: false, reason: 'wrong_code' };
    const digits = withoutSeparators(code);
    return looksLikeTotp(digits)
      ? this.useTotp(row, digits, manager)
      : this.useRecoveryCode(userId, code, manager);
  }

  /** Removes authenticator and recovery codes; false if the user had no confirmed second factor. */
  remove(userId: string, manager: EntityManager): Promise<boolean> {
    return removeSecondFactor(userId, manager);
  }

  /** Deletes enrolments and replacements nobody confirmed within an hour; returns how many went. */
  async deleteUnconfirmed(): Promise<number> {
    const before = new Date(this.clock.now().getTime() - UNCONFIRMED_LIFETIME_MS);
    const [, enrolments] = (await this.dataSource.query(
      'DELETE FROM user_totp WHERE confirmed_at IS NULL AND created_at <= $1',
      [before],
    )) as [unknown, number];
    const [, replacements] = (await this.dataSource.query(
      `UPDATE user_totp SET replacement_secret = NULL, replacement_pepper_id = NULL,
                            replacement_created_at = NULL
        WHERE replacement_created_at <= $1`,
      [before],
    )) as [unknown, number];
    return enrolments + replacements;
  }

  private async useTotp(
    row: UserTotp,
    code: string,
    manager: EntityManager,
  ): Promise<VerifyCodeResult> {
    const stored = { ciphertext: row.secret, pepperId: row.secretPepperId };
    const decrypted = this.decrypt(stored, row.userId, 'factor');
    if (decrypted === null) return { ok: false, reason: 'unreadable_secret' };
    const step = acceptedStep(decrypted.secret, code, this.clock.now(), row.lastStep);
    if (step === null) return { ok: false, reason: 'wrong_code' };
    const current = decrypted.needsReencryption
      ? this.cipher.encrypt(decrypted.secret, row.userId, 'factor')
      : stored;
    // Of two requests with the same code exactly one changes the row.
    const [, updated] = (await manager.query(
      `UPDATE user_totp SET last_step = $2, secret = $3, secret_pepper_id = $4
        WHERE user_id = $1 AND confirmed_at IS NOT NULL AND last_step < $2`,
      [row.userId, step, current.ciphertext, current.pepperId],
    )) as [unknown, number];
    return updated === 1 ? { ok: true, method: 'totp' } : { ok: false, reason: 'wrong_code' };
  }

  private async useRecoveryCode(
    userId: string,
    code: string,
    manager: EntityManager,
  ): Promise<VerifyCodeResult> {
    const hash = recoveryCodeHash(code);
    if (hash === null) return { ok: false, reason: 'wrong_code' };
    const [, used] = (await manager.query(
      `UPDATE user_recovery_code SET used_at = $3
        WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL`,
      [userId, hash, this.clock.now()],
    )) as [unknown, number];
    if (used !== 1) return { ok: false, reason: 'wrong_code' };
    const recoveryCodesLeft = await manager.countBy(UserRecoveryCode, { userId, usedAt: IsNull() });
    return { ok: true, method: 'recoveryCode', recoveryCodesLeft };
  }

  /** Starts or restarts a replacement; the confirmed authenticator stays valid meanwhile. */
  async beginReplacement(
    user: { id: string; email: string },
    manager: EntityManager,
  ): Promise<TotpEnrolment> {
    const secret = newTotpSecret();
    const stored = this.cipher.encrypt(secret, user.id, 'replacement');
    await manager.update(
      UserTotp,
      { userId: user.id, confirmedAt: Not(IsNull()) },
      {
        replacementSecret: stored.ciphertext,
        replacementPepperId: stored.pepperId,
        replacementCreatedAt: this.clock.now(),
      },
    );
    return { secret: base32(secret), otpauthUri: otpauthUri(secret, user.email) };
  }

  /**
   * The first right code of the new authenticator puts it in place of the old one. Returns `null`,
   * or why not. The user keeps the recovery codes and the date since when the factor exists.
   */
  async confirmReplacement(
    userId: string,
    code: string,
    manager: EntityManager,
  ): Promise<CodeFailure | 'expired' | null> {
    const now = this.clock.now();
    const row = await this.lockRow(userId, manager);
    if (
      row === null ||
      row.replacementSecret === null ||
      row.replacementPepperId === null ||
      row.replacementCreatedAt === null ||
      isStale(row.replacementCreatedAt, now)
    ) {
      return 'expired';
    }
    const stored = { ciphertext: row.replacementSecret, pepperId: row.replacementPepperId };
    const decrypted = this.decrypt(stored, userId, 'replacement');
    if (decrypted === null) return 'unreadable_secret';
    const step = acceptedStep(decrypted.secret, withoutSeparators(code), now, null);
    if (step === null) return 'wrong_code';
    // Encrypted again: the stored value is bound to its purpose.
    const factor = this.cipher.encrypt(decrypted.secret, userId, 'factor');
    await manager.update(
      UserTotp,
      { userId },
      {
        secret: factor.ciphertext,
        secretPepperId: factor.pepperId,
        lastStep: step,
        replacementSecret: null,
        replacementPepperId: null,
        replacementCreatedAt: null,
      },
    );
    return null;
  }

  /** Ten new recovery codes; the old ones, used or not, are gone. */
  async replaceRecoveryCodes(userId: string, manager: EntityManager): Promise<string[]> {
    await manager.delete(UserRecoveryCode, { userId });
    const codes = newRecoveryCodes();
    const now = this.clock.now();
    await manager.insert(
      UserRecoveryCode,
      codes.map((code) => ({
        id: uuidv7(now),
        userId,
        codeHash: recoveryCodeHash(code) as Buffer,
        createdAt: now,
        usedAt: null,
      })),
    );
    return codes;
  }

  /** Locks the row, so a change of the authenticator and the use of a code cannot overlap. */
  private lockRow(userId: string, manager: EntityManager): Promise<UserTotp | null> {
    return manager.findOne(UserTotp, {
      where: { userId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  private decrypt(stored: StoredSecret, userId: string, purpose: SecretPurpose) {
    const decrypted = this.cipher.decrypt(stored, userId, purpose);
    if (decrypted === null) {
      this.logger.warn(
        'The authenticator secret of a user cannot be decrypted: a recovery code or the command mfa-reset helps',
      );
    }
    return decrypted;
  }
}

/** Apps show a code as two groups of three digits; people type a space or any dash between them. */
const withoutSeparators = (code: string): string => code.replace(/[\s\p{Pd}]/gu, '');

const isStale = (createdAt: Date, now: Date): boolean =>
  now.getTime() - createdAt.getTime() >= UNCONFIRMED_LIFETIME_MS;
