import type { SignInStatus } from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { EntityManager } from 'typeorm';
import { AuditService } from '../../audit/audit.service.js';
import { CLOCK, type Clock } from '../../common/clock.js';
import { clientAddress } from '../../http/client-address.js';
import type { AuthMethod, PendingPurpose } from '../../identity/user-session.entity.js';
import { MfaPolicyService } from '../mfa/mfa-policy.service.js';
import { SecondFactorService } from '../mfa/second-factor.service.js';
import { RateLimiter } from '../rate-limit/rate-limiter.js';
import {
  SessionService,
  type StartedSession,
  setSessionCookie,
} from '../session/session.service.js';
import { lockUser } from './lock-user.js';
import { nextSignInStep } from './next-sign-in-step.js';
import { signInAccountChecks } from './sign-in-limits.js';

/** A user who proved who they are with `method`, in this request. */
export interface SignIn {
  user: { id: string; email: string };
  method: AuthMethod;
  request: Request;
}

/** The new session of the browser and what it is worth. */
export interface SignInResult {
  status: SignInStatus;
  session: StartedSession;
}

/**
 * Completes every sign-in (ADR 0024): sign-in, sign-up and the instance setup come here once the
 * user is known, the second factor once it was checked, and nothing else starts a session for a user
 * (`session-starters.spec.ts`). A password change only replaces a session that already exists
 * (`SessionService.rotate`).
 */
@Injectable()
export class SignInCompletionService {
  constructor(
    private readonly sessions: SessionService,
    private readonly factors: SecondFactorService,
    private readonly policy: MfaPolicyService,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Inside the caller's transaction: ends the request's previous session (usually the pre-session
   * that carried the CSRF token) and starts a new one (rotation) – signed in, or pending while
   * the second factor is missing.
   */
  async complete(signIn: SignIn, manager: EntityManager): Promise<SignInResult> {
    const { user, method, request } = signIn;
    await lockUser(user.id, manager);
    const hasFactor = (await this.factors.status(user.id, manager)) !== null;
    // Already looked up by the guards for this request: no second connection inside a transaction.
    const previous = await this.sessions.current(request);
    if (previous !== null) await this.sessions.end(previous.id, manager);

    const status = nextSignInStep(method, { hasFactor }, this.policy.local);
    if (status === 'signedIn') return this.signIn(signIn, null, manager);

    const purpose: PendingPurpose = status === 'mfaRequired' ? 'verify' : 'enrol';
    await this.audit.record(
      {
        action: 'auth.signIn.mfaRequired',
        target: { type: 'app_user', id: user.id },
        meta: { ip: clientAddress(request), purpose },
      },
      manager,
    );
    const session = await this.sessions.startPending({ userId: user.id, purpose }, manager);
    return { status, session };
  }

  /**
   * Inside the caller's transaction, after the second factor of a pending sign-in was checked: the
   * pending sign-in ends and the signed-in session begins. `null` if the pending sign-in has ended
   * in the meantime; the caller rolls back.
   */
  async completePending(
    pending: { sessionId: string; user: { id: string; email: string } },
    request: Request,
    manager: EntityManager,
  ): Promise<SignInResult | null> {
    if (!(await this.sessions.endPending(pending.sessionId, manager))) return null;
    // Only a password leads to a pending sign-in (`nextSignInStep`).
    const signIn: SignIn = { user: pending.user, method: 'password', request };
    return this.signIn(signIn, this.clock.now(), manager);
  }

  /** Hands the new session to the browser, after the transaction; returns the response body. */
  deliver(
    { status, session }: SignInResult,
    request: Request,
    response: Response,
  ): { status: SignInStatus } {
    setSessionCookie(response, session);
    this.sessions.replaceCurrent(request, session);
    return { status };
  }

  /**
   * The sign-in is complete, under the lock of the user: clears the account's sign-in counters,
   * records it and when it was, and starts the session.
   */
  private async signIn(
    { user, method, request }: SignIn,
    mfaVerifiedAt: Date | null,
    manager: EntityManager,
  ): Promise<SignInResult> {
    const ip = clientAddress(request);
    await this.limiter.reset(signInAccountChecks(user.email, ip), manager);
    await this.audit.record(
      { action: 'auth.signIn.succeeded', actorUserId: user.id, meta: { ip } },
      manager,
    );
    await manager.query('UPDATE app_user SET last_sign_in_at = $2 WHERE id = $1', [
      user.id,
      this.clock.now(),
    ]);
    const session = await this.sessions.startSignedIn(
      {
        userId: user.id,
        authMethod: method,
        mfaVerifiedAt,
        passwordConfirmed: method === 'password',
        userAgent: request.headers['user-agent'],
      },
      manager,
    );
    return { status: 'signedIn', session };
  }
}
