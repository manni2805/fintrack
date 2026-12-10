import { ErrorCode, type FieldError } from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { DataSource } from 'typeorm';
import { AuditService } from '../../audit/audit.service.js';
import { CLOCK, type Clock } from '../../common/clock.js';
import { ApiException } from '../../http/api-exception.js';
import { clientAddress } from '../../http/client-address.js';
import { AppUser } from '../../identity/app-user.entity.js';
import type { PasswordChangeRequestDto } from '../dto/password-change-request.dto.js';
import { type RateLimitCheck, RateLimiter, perAddress } from '../rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../rate-limit/rate-limits.js';
import type { SignedInSession } from '../session/auth.guard.js';
import {
  SessionService,
  type StartedSession,
  passwordSession,
} from '../session/session.service.js';
import { COMMON_PASSWORDS, type CommonPasswordCheck } from './common-passwords.js';
import { PasswordHasher } from './password-hasher.js';
import { passwordPolicyError } from './password-policy.js';
import { PasswordResetLinks } from './password-reset-links.js';

/** Field error for a wrong current password (B25: a field error, not 401). */
export const CURRENT_PASSWORD_INCORRECT = 'CURRENT_PASSWORD_INCORRECT';

/** Changing the own password with the current one (B25, ADR 0012). */
@Injectable()
export class PasswordChangeService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly hasher: PasswordHasher,
    @Inject(COMMON_PASSWORDS) private readonly commonPasswords: CommonPasswordCheck,
    private readonly sessions: SessionService,
    private readonly resetLinks: PasswordResetLinks,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Rate limits per address, then per account (every attempt counts, success clears the account
   * counter). A wrong current password and a refused new password are reported together as field
   * errors. On success one transaction stores the new hash, ends every other session, deletes an
   * unused reset link and replaces the current session with a new one (new cookie, new CSRF token).
   */
  async change(
    dto: PasswordChangeRequestDto,
    session: SignedInSession,
    request: Request,
  ): Promise<StartedSession> {
    const ip = clientAddress(request);
    await this.limiter.consume([perAddress(RATE_LIMITS.passwordChangeIp, ip)], ip);
    const account: RateLimitCheck[] = [
      { limit: RATE_LIMITS.passwordChangeAccount, subject: session.userId },
    ];
    await this.limiter.consume(account, ip);

    const user = await this.dataSource.getRepository(AppUser).findOneBy({ id: session.userId });
    if (user === null) throw new ApiException(401, ErrorCode.UNAUTHENTICATED);
    const current = await this.hasher.verify(
      { hash: user.passwordHash, pepperId: user.passwordPepperId },
      dto.currentPassword,
    );
    const errors: Record<string, FieldError> = {};
    if (!current.valid)
      errors['currentPassword'] = { code: CURRENT_PASSWORD_INCORRECT, params: {} };
    const policyError = passwordPolicyError(dto.newPassword, this.commonPasswords);
    if (policyError !== null) errors['newPassword'] = policyError;
    if (!current.valid) {
      await this.audit.record({
        action: 'auth.password.changeFailed',
        actorUserId: user.id,
        target: { type: 'app_user', id: user.id },
        meta: { ip },
      });
    }
    if (Object.keys(errors).length > 0) {
      throw new ApiException(400, ErrorCode.VALIDATION_FAILED, {}, errors);
    }

    const stored = await this.hasher.hash(dto.newPassword);
    return this.dataSource.transaction(async (manager) => {
      await manager.query(
        `UPDATE app_user SET password_hash = $2, password_pepper_id = $3, password_changed_at = $4
          WHERE id = $1`,
        [user.id, stored.hash, stored.pepperId, this.clock.now()],
      );
      const endedSessions = await this.sessions.endAllOfUser(user.id, manager, session.id);
      await this.sessions.end(session.id, manager);
      await this.resetLinks.deleteUnused(user.id, manager);
      await this.limiter.reset(account, manager);
      await this.audit.record(
        {
          action: 'auth.password.changed',
          actorUserId: user.id,
          target: { type: 'app_user', id: user.id },
          meta: { ip, endedSessions },
        },
        manager,
      );
      return this.sessions.start(user.id, manager, passwordSession(request));
    });
  }
}
