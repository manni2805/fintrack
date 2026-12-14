import { Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../../audit/audit.service.js';
import { clientAddress } from '../../http/client-address.js';
import { type PendingSignIn, SessionService } from '../session/session.service.js';
import { lockUser } from '../sign-in/lock-user.js';
import {
  SignInCompletionService,
  type SignInResult,
} from '../sign-in/sign-in-completion.service.js';
import { codeInvalid, signInExpired } from './mfa-errors.js';
import { type CodeFailure, SecondFactorService } from './second-factor.service.js';

/** The second step of a sign-in: the code of a user whose password was right (ADR 0024). */
@Injectable()
export class MfaSignInService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly sessions: SessionService,
    private readonly factors: SecondFactorService,
    private readonly completion: SignInCompletionService,
    private readonly audit: AuditService,
  ) {}

  /**
   * At most five codes per pending sign-in, counted before the check, after which it ends. A right
   * code ends the pending sign-in and starts the signed-in session, all in one transaction.
   */
  async verify(code: string, request: Request): Promise<SignInResult> {
    const ip = clientAddress(request);
    const pending = await this.sessions.pendingSignIn(request, 'verify');
    if (pending === null) throw signInExpired();
    const attemptsLeft = await this.sessions.claimPendingAttempt(pending.sessionId);
    if (attemptsLeft === null) throw signInExpired();

    const outcome = await this.dataSource.transaction((manager) =>
      this.useCode(pending, code, request, manager),
    );
    if (typeof outcome !== 'string') return outcome;
    await this.audit.record({
      action: 'auth.mfa.failed',
      target: { type: 'app_user', id: pending.userId },
      meta: { ip, reason: outcome, step: 'signIn' },
    });
    if (attemptsLeft === 0) await this.sessions.end(pending.sessionId);
    throw codeInvalid();
  }

  /** The completed sign-in, or why the code was refused. */
  private async useCode(
    pending: PendingSignIn,
    code: string,
    request: Request,
    manager: EntityManager,
  ): Promise<SignInResult | CodeFailure> {
    const user = await lockUser(pending.userId, manager);
    if (user === null) throw signInExpired();
    const checked = await this.factors.verify(user.id, code, manager);
    if (!checked.ok) return checked.reason;
    if (checked.method === 'recoveryCode') {
      const status = await this.factors.status(user.id, manager);
      await this.audit.record(
        {
          action: 'auth.mfa.recoveryCodeUsed',
          actorUserId: user.id,
          target: { type: 'app_user', id: user.id },
          meta: {
            ip: clientAddress(request),
            recoveryCodesLeft: status?.recoveryCodesLeft ?? 0,
          },
        },
        manager,
      );
    }
    const pendingUser = { sessionId: pending.sessionId, user };
    const signedIn = await this.completion.completePending(pendingUser, request, manager);
    // Ended by a concurrent request; the thrown error gives the code back.
    if (signedIn === null) throw signInExpired();
    return signedIn;
  }
}
