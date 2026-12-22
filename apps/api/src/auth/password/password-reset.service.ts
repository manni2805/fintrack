import { ErrorCode } from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { DataSource } from 'typeorm';
import { AuditService } from '../../audit/audit.service.js';
import { CLOCK, type Clock } from '../../common/clock.js';
import { ApiException } from '../../http/api-exception.js';
import { clientAddress } from '../../http/client-address.js';
import type { PasswordResetRequestDto } from '../dto/password-reset-request.dto.js';
import { RateLimiter, perAddress } from '../rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../rate-limit/rate-limits.js';
import { SessionService } from '../session/session.service.js';
import { lockUser } from '../sign-in/lock-user.js';
import { COMMON_PASSWORDS, type CommonPasswordCheck } from './common-passwords.js';
import { PasswordHasher } from './password-hasher.js';
import { passwordPolicyError } from './password-policy.js';
import { PasswordResetLinks } from './password-reset-links.js';

const resetTokenInvalid = () => new ApiException(404, ErrorCode.RESET_TOKEN_INVALID);

/** Setting a new password with a one-time link (A04, ADR 0001, ADR 0012). */
@Injectable()
export class PasswordResetService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly links: PasswordResetLinks,
    private readonly hasher: PasswordHasher,
    @Inject(COMMON_PASSWORDS) private readonly commonPasswords: CommonPasswordCheck,
    private readonly sessions: SessionService,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Rate limit per address, then the link (404 RESET_TOKEN_INVALID: unknown, expired, used and
   * replaced look the same), then the password policy – a refused password keeps the link usable.
   * One transaction uses up the link, sets the hash with the current pepper and ends **every**
   * session of the user (ADR 0012); nobody is signed in afterwards, the user signs in with the new
   * password (A04 → A03).
   */
  async reset(dto: PasswordResetRequestDto, request: Request): Promise<void> {
    const ip = clientAddress(request);
    await this.limiter.consume([perAddress(RATE_LIMITS.passwordResetIp, ip)], ip);
    const token = await this.links.findUsable(dto.token);
    if (token === null) throw resetTokenInvalid();
    const policyError = passwordPolicyError(dto.password, this.commonPasswords);
    if (policyError !== null) {
      throw new ApiException(400, ErrorCode.VALIDATION_FAILED, {}, { password: policyError });
    }
    const stored = await this.hasher.hash(dto.password);

    await this.dataSource.transaction(async (manager) => {
      // The user before the token, as when a link is created: the other way round both would wait.
      await lockUser(token.userId, manager);
      if (!(await this.links.use(token.id, manager))) throw resetTokenInvalid();
      // The other class's unused link (mailed or issued) stops working too.
      await this.links.deleteUnused(token.userId, manager);
      // Never a first password, even if the account lost its password a moment ago (ADR 0024), and
      // none for an account that was deactivated meanwhile (ADR 0030).
      const [, updated] = (await manager.query(
        `UPDATE app_user SET password_hash = $2, password_pepper_id = $3, password_changed_at = $4
          WHERE id = $1 AND password_hash IS NOT NULL AND deactivated_at IS NULL`,
        [token.userId, stored.hash, stored.pepperId, this.clock.now()],
      )) as [unknown, number];
      if (updated === 0) throw resetTokenInvalid();
      if (token.origin === 'self') {
        // A requested link was mailed to the stored address: using it proves the address.
        await manager.query(
          'UPDATE app_user SET email_verified_at = $2 WHERE id = $1 AND email_verified_at IS NULL',
          [token.userId, this.clock.now()],
        );
      }
      const endedSessions = await this.sessions.endAllOfUser(token.userId, manager);
      // A valid link proves the account's owner (or the admin who made the link): attempts from
      // many addresses that used up the per-account sign-in limit no longer lock them out.
      const [user] = (await manager.query('SELECT email FROM app_user WHERE id = $1', [
        token.userId,
      ])) as { email: string }[];
      if (user !== undefined) {
        await this.limiter.reset(
          [{ limit: RATE_LIMITS.signInAccount, subject: user.email.toLowerCase() }],
          manager,
        );
      }
      await this.audit.record(
        {
          action: 'auth.password.reset',
          actorUserId: token.userId,
          target: { type: 'app_user', id: token.userId },
          meta: { ip, origin: token.origin, endedSessions },
        },
        manager,
      );
    });
  }
}
