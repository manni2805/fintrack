import { Injectable } from '@nestjs/common';
import type { SignInStatus } from '@fintrack/shared';
import type { Request, Response } from 'express';
import type { EntityManager } from 'typeorm';
import { AuditService } from '../../audit/audit.service.js';
import { clientAddress } from '../../http/client-address.js';
import type { AuthMethod } from '../../identity/user-session.entity.js';
import { RateLimiter } from '../rate-limit/rate-limiter.js';
import {
  SessionService,
  type StartedSession,
  setSessionCookie,
} from '../session/session.service.js';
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
 * user is known, and nothing else starts a session for a user (`session-starters.spec.ts`). A
 * password change only replaces a session that already exists (`SessionService.rotate`).
 */
@Injectable()
export class SignInCompletionService {
  constructor(
    private readonly sessions: SessionService,
    private readonly limiter: RateLimiter,
    private readonly audit: AuditService,
  ) {}

  /**
   * Inside the caller's transaction: ends the request's previous session (usually the pre-session
   * that carried the CSRF token), clears the account's sign-in counters, records the sign-in and
   * starts a new session (rotation).
   */
  async complete(signIn: SignIn, manager: EntityManager): Promise<SignInResult> {
    const { user, method, request } = signIn;
    const ip = clientAddress(request);
    // Already looked up by the guards for this request: no second connection inside a transaction.
    const previous = await this.sessions.current(request);
    if (previous !== null) await this.sessions.end(previous.id, manager);
    await this.limiter.reset(signInAccountChecks(user.email, ip), manager);
    await this.audit.record(
      { action: 'auth.signIn.succeeded', actorUserId: user.id, meta: { ip } },
      manager,
    );
    const session = await this.sessions.startSignedIn(
      {
        userId: user.id,
        authMethod: method,
        mfaVerifiedAt: null,
        passwordConfirmed: method === 'password',
        userAgent: request.headers['user-agent'],
      },
      manager,
    );
    return { status: 'signedIn', session };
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
}
