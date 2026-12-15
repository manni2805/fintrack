import { ErrorCode } from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import type { Request } from 'express';
import type { EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { MfaCodeCheck } from '../auth/mfa/mfa-code-check.service.js';
import { MfaCodeLimiter } from '../auth/mfa/mfa-code-limiter.js';
import { codeInvalid, passwordIncorrect } from '../auth/mfa/mfa-errors.js';
import { type CodeFailure, SecondFactorService } from '../auth/mfa/second-factor.service.js';
import { CurrentPasswordService } from '../auth/password/current-password.service.js';
import type { SignedInSession } from '../auth/session/auth.guard.js';
import { SessionService } from '../auth/session/session.service.js';
import { lockUserWithPassword } from '../auth/sign-in/lock-user.js';
import { ApiException } from '../http/api-exception.js';
import { clientAddress } from '../http/client-address.js';
import { fieldErrorCode } from '../http/validation.js';
import { AccountRemoval, lastInstanceAdmin } from './account-removal.service.js';
import type { AccountDeletionRequestDto } from './dto/account-deletion-request.dto.js';

/** The second factor is on and the request has no code: what the DTO of `turn-off` answers. */
const codeMissing = () =>
  new ApiException(
    400,
    ErrorCode.VALIDATION_FAILED,
    {},
    { code: { code: fieldErrorCode('isString'), params: {} } },
  );

/**
 * Deleting the own account (B26): proves that the request comes from the user – the current
 * password and, with a second factor, a code (ADR 0024) – and leaves the rest to `AccountRemoval`.
 */
@Injectable()
export class AccountDeletionService {
  constructor(
    private readonly removal: AccountRemoval,
    private readonly currentPassword: CurrentPasswordService,
    private readonly factors: SecondFactorService,
    private readonly codes: MfaCodeLimiter,
    private readonly codeCheck: MfaCodeCheck,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  /**
   * The order is the one of turning the second factor off: what can never succeed first (the only
   * instance admin, a missing code), without counting an attempt; then the password; only with the
   * right one the code. The checks are repeated under the locks of the deletion, because the
   * password takes a while and the locks may have to be waited for.
   */
  async delete(
    dto: AccountDeletionRequestDto,
    session: SignedInSession,
    request: Request,
  ): Promise<void> {
    const { userId } = session;
    const ip = clientAddress(request);
    if (await this.removal.isLastInstanceAdmin(userId)) throw lastInstanceAdmin();
    const needsCode = (await this.factors.status(userId)) !== null;
    if (needsCode && dto.code === undefined) throw codeMissing();

    const { user, valid } = await this.currentPassword.check(userId, dto.currentPassword, ip);
    if (!valid) {
      await this.recordFailure(userId, ip, 'wrong_password');
      throw passwordIncorrect();
    }
    await this.currentPassword.clear(userId);
    const counted =
      needsCode && dto.code !== undefined
        ? { code: dto.code, attempt: await this.codes.count(userId, dto.code, ip, 'change') }
        : null;

    const refused = await this.removal.remove(userId, ip, async (manager) => {
      await this.assertUnchanged(session, user.passwordChangedAt, manager);
      return counted === null
        ? null
        : this.codeCheck.use(counted.code, counted.attempt, ip, manager);
    });
    if (refused !== null) {
      await this.recordFailure(userId, ip, refused);
      throw codeInvalid();
    }
  }

  /**
   * Under the lock of the user: the session was not ended and the password not changed since it was
   * checked. A second factor that was set up meanwhile has ended the session as well.
   */
  private async assertUnchanged(
    session: SignedInSession,
    passwordChangedAt: Date | null,
    manager: EntityManager,
  ): Promise<void> {
    if (!(await this.sessions.isSignedIn(session, manager))) {
      throw new ApiException(401, ErrorCode.UNAUTHENTICATED);
    }
    if (!(await lockUserWithPassword(session.userId, passwordChangedAt, manager))) {
      throw passwordIncorrect();
    }
  }

  /** Nobody proved to be the user, so the event has no actor (as `auth.mfa.failed`). */
  private recordFailure(
    userId: string,
    ip: string,
    reason: CodeFailure | 'wrong_password',
  ): Promise<void> {
    return this.audit.record({
      action: 'auth.account.deletionFailed',
      target: { type: 'app_user', id: userId },
      meta: { ip, reason },
    });
  }
}
