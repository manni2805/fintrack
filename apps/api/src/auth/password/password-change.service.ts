import { CURRENT_PASSWORD_INCORRECT, ErrorCode, type FieldError } from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { DataSource } from 'typeorm';
import { AuditService } from '../../audit/audit.service.js';
import { CLOCK, type Clock } from '../../common/clock.js';
import { ApiException } from '../../http/api-exception.js';
import { clientAddress } from '../../http/client-address.js';
import type { PasswordChangeRequestDto } from '../dto/password-change-request.dto.js';
import type { SignedInSession } from '../session/auth.guard.js';
import { SessionService, type StartedSession } from '../session/session.service.js';
import { COMMON_PASSWORDS, type CommonPasswordCheck } from './common-passwords.js';
import { CurrentPasswordService } from './current-password.service.js';
import { PasswordHasher } from './password-hasher.js';
import { passwordPolicyError } from './password-policy.js';
import { PasswordResetLinks } from './password-reset-links.js';

/** Changing the own password with the current one (B25, ADR 0012). */
@Injectable()
export class PasswordChangeService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly hasher: PasswordHasher,
    @Inject(COMMON_PASSWORDS) private readonly commonPasswords: CommonPasswordCheck,
    private readonly sessions: SessionService,
    private readonly resetLinks: PasswordResetLinks,
    private readonly currentPassword: CurrentPasswordService,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Rate limits per address, then per account (every attempt counts, success clears the account
   * counter). A wrong current password and a refused new password are reported together as field
   * errors. On success one transaction stores the new hash, ends every other session, deletes an
   * unused reset link and replaces the current session with a new one (new cookie, new CSRF token)
   * that keeps its sign-in method and second factor.
   */
  async change(
    dto: PasswordChangeRequestDto,
    session: SignedInSession,
    request: Request,
  ): Promise<StartedSession> {
    const ip = clientAddress(request);
    const { user, valid } = await this.currentPassword.check(
      session.userId,
      dto.currentPassword,
      ip,
    );
    const errors: Record<string, FieldError> = {};
    if (!valid) errors['currentPassword'] = { code: CURRENT_PASSWORD_INCORRECT, params: {} };
    const policyError = passwordPolicyError(dto.newPassword, this.commonPasswords);
    if (policyError !== null) errors['newPassword'] = policyError;
    if (!valid) {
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
      const [, updated] = (await manager.query(
        `UPDATE app_user SET password_hash = $2, password_pepper_id = $3, password_changed_at = $4
          WHERE id = $1`,
        [user.id, stored.hash, stored.pepperId, this.clock.now()],
      )) as [unknown, number];
      // The account was deleted while the password was checked.
      if (updated === 0) throw new ApiException(401, ErrorCode.UNAUTHENTICATED);
      const endedSessions = await this.sessions.endAllOfUser(user.id, manager, session.id);
      await this.resetLinks.deleteUnused(user.id, manager);
      await this.currentPassword.clear(user.id, manager);
      await this.audit.record(
        {
          action: 'auth.password.changed',
          actorUserId: user.id,
          target: { type: 'app_user', id: user.id },
          meta: { ip, endedSessions },
        },
        manager,
      );
      return this.sessions.rotate(session, request, manager, { passwordConfirmed: true });
    });
  }
}
