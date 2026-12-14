import { CURRENT_PASSWORD_INCORRECT, ErrorCode } from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../../audit/audit.service.js';
import { CLOCK, type Clock } from '../../common/clock.js';
import { ApiException } from '../../http/api-exception.js';
import { clientAddress } from '../../http/client-address.js';
import { CurrentPasswordService } from '../password/current-password.service.js';
import { RateLimiter } from '../rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../rate-limit/rate-limits.js';
import type { SignedInSession } from '../session/auth.guard.js';
import { SessionService, type StartedSession } from '../session/session.service.js';
import { lockUser } from '../sign-in/lock-user.js';
import {
  SignInCompletionService,
  type SignInResult,
} from '../sign-in/sign-in-completion.service.js';
import { alreadyEnabled, codeInvalid, enrolmentExpired, signInExpired } from './mfa-errors.js';
import { SecondFactorService, type TotpEnrolment } from './second-factor.service.js';

/** An enrolment whose first code was right. */
interface Confirmed<T> {
  next: T;
  recoveryCodes: string[];
}

/**
 * Setting up the second factor (ADR 0024): from the profile of a signed-in user, who gives the
 * password again, or in the middle of a sign-in where it is required. Either way the first right code
 * makes it count, replaces the session and ends every other one of the user: they started
 * without the second factor.
 */
@Injectable()
export class MfaEnrolmentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly sessions: SessionService,
    private readonly factors: SecondFactorService,
    private readonly completion: SignInCompletionService,
    private readonly currentPassword: CurrentPasswordService,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** A signed-in user starts; the password proves it is not just someone at an open browser. */
  async start(
    password: string,
    session: SignedInSession,
    request: Request,
  ): Promise<TotpEnrolment> {
    const ip = clientAddress(request);
    const { user, valid } = await this.currentPassword.check(session.userId, password, ip);
    if (!valid) {
      await this.recordFailure(user.id, ip, 'wrong_password');
      const error = { code: CURRENT_PASSWORD_INCORRECT, params: {} };
      throw new ApiException(400, ErrorCode.VALIDATION_FAILED, {}, { currentPassword: error });
    }
    await this.currentPassword.clear(user.id);
    return this.begin(user.id, ip);
  }

  /** The first code of a signed-in user. */
  async confirm(
    code: string,
    session: SignedInSession,
    request: Request,
  ): Promise<Confirmed<StartedSession>> {
    return this.confirmCode(session.userId, code, request, async (_user, manager) => {
      const changes = { mfaVerifiedAt: this.clock.now() };
      const next = await this.sessions.rotate(session, request, manager, changes);
      return { next, sessionId: next.id };
    });
  }

  /** The same in the middle of a sign-in: the password was right a moment ago. */
  async startPending(request: Request): Promise<TotpEnrolment> {
    const pending = await this.sessions.pendingSignIn(request, 'enrol');
    if (pending === null) throw signInExpired();
    return this.begin(pending.userId, clientAddress(request));
  }

  /** The first code completes the sign-in. */
  async confirmPending(code: string, request: Request): Promise<Confirmed<SignInResult>> {
    const pending = await this.sessions.pendingSignIn(request, 'enrol');
    if (pending === null) throw signInExpired();
    return this.confirmCode(pending.userId, code, request, async (user, manager) => {
      const pendingUser = { sessionId: pending.sessionId, user };
      const next = await this.completion.completePending(pendingUser, request, manager);
      if (next === null) throw signInExpired();
      return { next, sessionId: next.session.id };
    });
  }

  private async begin(userId: string, ip: string): Promise<TotpEnrolment> {
    await this.limit(userId, ip);
    const enrolment = await this.dataSource.transaction(async (manager) => {
      const user = await lockUser(userId, manager);
      return user === null ? null : this.factors.beginEnrolment(user, manager);
    });
    if (enrolment === null) throw alreadyEnabled();
    return enrolment;
  }

  private async confirmCode<T>(
    userId: string,
    code: string,
    request: Request,
    startSession: (
      user: { id: string; email: string },
      manager: EntityManager,
    ) => Promise<{ next: T; sessionId: string }>,
  ): Promise<Confirmed<T>> {
    const ip = clientAddress(request);
    await this.limit(userId, ip);
    const outcome = await this.dataSource.transaction(async (manager) => {
      const user = await lockUser(userId, manager);
      if (user === null) return 'expired';
      const confirmed = await this.factors.confirmEnrolment(user.id, code, manager);
      if (!confirmed.ok) return confirmed.reason;
      const { next, sessionId } = await startSession(user, manager);
      const endedSessions = await this.sessions.endAllOfUser(user.id, manager, sessionId);
      await this.audit.record(
        {
          action: 'auth.mfa.enrolled',
          actorUserId: user.id,
          target: { type: 'app_user', id: user.id },
          meta: { ip, endedSessions },
        },
        manager,
      );
      return { next, recoveryCodes: confirmed.recoveryCodes };
    });
    if (outcome === 'expired') throw enrolmentExpired();
    if (typeof outcome !== 'string') return outcome;
    await this.recordFailure(userId, ip, outcome);
    throw codeInvalid();
  }

  private limit(userId: string, ip: string): Promise<void> {
    return this.limiter.consume([{ limit: RATE_LIMITS.mfaEnrolmentAccount, subject: userId }], ip);
  }

  private recordFailure(userId: string, ip: string, reason: string): Promise<void> {
    return this.audit.record({
      action: 'auth.mfa.failed',
      target: { type: 'app_user', id: userId },
      meta: { ip, reason, step: 'enrolment' },
    });
  }
}
