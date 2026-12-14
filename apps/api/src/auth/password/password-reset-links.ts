import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../../audit/audit.service.js';
import { CLOCK, type Clock } from '../../common/clock.js';
import { uuidv7 } from '../../common/uuid.js';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';
import type { ResetTokenOrigin } from '../../identity/password-reset-token.entity.js';
import { newLinkToken, sha256 } from '../session/tokens.js';

const MINUTE_MS = 60 * 1000;

/**
 * How long a reset link works (ADR 0012): 30 minutes for a link the user requested by mail, 24 hours
 * for a link the instance admin or the CLI created and passes on by another channel.
 */
export const RESET_LINK_LIFETIME_MS: Readonly<Record<ResetTokenOrigin, number>> = {
  self: 30 * MINUTE_MS,
  admin: 24 * 60 * MINUTE_MS,
  cli: 24 * 60 * MINUTE_MS,
};

export interface CreatedResetLink {
  /** `APP_URL/reset-password#token=…`; the plain token exists only here. */
  link: string;
  expiresAt: Date;
}

/** An unused, unexpired reset token. */
export interface UsableResetToken {
  id: string;
  userId: string;
  origin: ResetTokenOrigin;
}

/**
 * One-time password reset links (ADR 0001, ADR 0012): 256-bit tokens stored only as SHA-256, single
 * use, the token in the URL fragment. One unused link per user and origin class – requested by
 * mail (`self`) or issued by the admin or the CLI: a new link replaces the older one of its class
 * only, and using any link deletes all unused links of the user.
 */
@Injectable()
export class PasswordResetLinks {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'appOrigin'>,
    private readonly audit: AuditService,
  ) {}

  /**
   * Creates a link for a user and deletes the user's older unused link **of the same class** in the
   * same transaction (a mailed request never replaces an issued link). Audited without the token.
   */
  async create(input: {
    userId: string;
    origin: ResetTokenOrigin;
    createdBy?: string | null;
  }): Promise<CreatedResetLink> {
    const now = this.clock.now();
    const token = newLinkToken();
    const expiresAt = new Date(now.getTime() + RESET_LINK_LIFETIME_MS[input.origin]);
    const createdBy = input.createdBy ?? null;
    await this.dataSource.transaction(async (manager) => {
      await manager.query(
        `DELETE FROM password_reset_token
          WHERE user_id = $1 AND used_at IS NULL AND (origin = 'self') = $2`,
        [input.userId, input.origin === 'self'],
      );
      await manager.query(
        `INSERT INTO password_reset_token (id, user_id, token_hash, origin, created_by, created_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [uuidv7(now), input.userId, sha256(token), input.origin, createdBy, now, expiresAt],
      );
      await this.audit.record(
        {
          action: 'auth.password.resetLinkCreated',
          actorUserId: createdBy,
          target: { type: 'app_user', id: input.userId },
          meta: { origin: input.origin },
        },
        manager,
      );
    });
    return { link: `${this.config.appOrigin}/reset-password#token=${token}`, expiresAt };
  }

  /** The unused, unexpired token, or `null`; unknown, used and expired look the same. */
  async findUsable(token: string): Promise<UsableResetToken | null> {
    const [row] = (await this.dataSource.query(
      `SELECT id, user_id, origin FROM password_reset_token
        WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $2`,
      [sha256(token), this.clock.now()],
    )) as { id: string; user_id: string; origin: ResetTokenOrigin }[];
    return row === undefined ? null : { id: row.id, userId: row.user_id, origin: row.origin };
  }

  /**
   * Marks the token as used inside the reset transaction. One conditional update: of two
   * concurrent resets with the same token, the second waits for the first and then finds it used.
   * Returns false if the token is no longer usable.
   */
  async use(tokenId: string, manager: EntityManager): Promise<boolean> {
    const now = this.clock.now();
    const [, affected] = (await manager.query(
      `UPDATE password_reset_token SET used_at = $2
        WHERE id = $1 AND used_at IS NULL AND expires_at > $2`,
      [tokenId, now],
    )) as [unknown, number];
    return affected === 1;
  }

  /** Deletes all unused links of the user (a link was used, the password changed). */
  async deleteUnused(userId: string, manager: EntityManager): Promise<void> {
    await manager.query('DELETE FROM password_reset_token WHERE user_id = $1 AND used_at IS NULL', [
      userId,
    ]);
  }

  /** Deletes expired tokens, used or not (clean-up); returns how many rows went. */
  async deleteExpired(): Promise<number> {
    const [, count] = (await this.dataSource.query(
      'DELETE FROM password_reset_token WHERE expires_at <= $1',
      [this.clock.now()],
    )) as [unknown, number];
    return count;
  }
}
