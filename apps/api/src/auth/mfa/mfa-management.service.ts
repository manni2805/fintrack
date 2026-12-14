import { ErrorCode } from '@fintrack/shared';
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
import { type MfaStep, mfaChanged, mfaFailed } from './mfa-audit.js';
import { codeInvalid, enrolmentExpired, notEnabled, passwordIncorrect } from './mfa-errors.js';
import { MfaCodeLimiter } from './mfa-code-limiter.js';
import { MfaPolicyService } from './mfa-policy.service.js';
import {
  type CodeFailure,
  SecondFactorService,
  type TotpEnrolment,
} from './second-factor.service.js';

/** What every change of an existing second factor asks for. */
export interface MfaProof {
  currentPassword: string;
  /** A code of the authenticator app or a recovery code. */
  code: string;
}

/**
 * Changes of an existing second factor by its signed-in user (ADR 0024). Each needs the current
 * password and a valid code: neither a stolen session nor a stolen password is enough.
 */
@Injectable()
export class MfaManagementService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly sessions: SessionService,
    private readonly factors: SecondFactorService,
    private readonly policy: MfaPolicyService,
    private readonly currentPassword: CurrentPasswordService,
    private readonly limiter: RateLimiter,
    private readonly codes: MfaCodeLimiter,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Ten new recovery codes; the old ones stop working. */
  regenerateRecoveryCodes(
    proof: MfaProof,
    session: SignedInSession,
    request: Request,
  ): Promise<string[]> {
    const ip = clientAddress(request);
    return this.proven(proof, session, ip, 'recoveryCodes', async (user, manager) => {
      const codes = await this.factors.replaceRecoveryCodes(user.id, manager);
      const entry = mfaChanged('auth.mfa.recoveryCodesRegenerated', user.id, { ip });
      await this.audit.record(entry, manager);
      return codes;
    });
  }

  /**
   * Removes authenticator and recovery codes. Sessions stay signed in but no longer count as
   * checked; sign-ins that wait for a code end.
   */
  async turnOff(proof: MfaProof, session: SignedInSession, request: Request): Promise<void> {
    if (this.policy.local === 'required') throw new ApiException(403, ErrorCode.FORBIDDEN);
    const ip = clientAddress(request);
    await this.proven(proof, session, ip, 'turnOff', async (user, manager) => {
      await this.factors.remove(user.id, manager);
      await this.sessions.forgetSecondFactor(user.id, manager);
      await this.audit.record(mfaChanged('auth.mfa.turnedOff', user.id, { ip }), manager);
    });
  }

  /** A new authenticator, valid only after its first code; the old one works until then. */
  startReplacement(
    proof: MfaProof,
    session: SignedInSession,
    request: Request,
  ): Promise<TotpEnrolment> {
    const ip = clientAddress(request);
    return this.proven(proof, session, ip, 'replacement', (user, manager) =>
      this.factors.beginReplacement(user, manager),
    );
  }

  /**
   * The first code of the new authenticator: it takes over, this session is replaced and every other
   * one ends, because the old authenticator may be in other hands. The recovery codes stay.
   */
  async confirmReplacement(
    code: string,
    session: SignedInSession,
    request: Request,
  ): Promise<StartedSession> {
    const ip = clientAddress(request);
    const { userId } = session;
    await this.limiter.consume([{ limit: RATE_LIMITS.mfaEnrolmentAccount, subject: userId }], ip);
    const outcome = await this.dataSource.transaction(async (manager) => {
      await lockUser(userId, manager);
      const refused = await this.factors.confirmReplacement(userId, code, manager);
      if (refused !== null) return refused;
      const changes = { mfaVerifiedAt: this.clock.now() };
      const next = await this.sessions.rotate(session, request, manager, changes);
      const endedSessions = await this.sessions.endAllOfUser(userId, manager, next.id);
      const meta = { ip, endedSessions };
      await this.audit.record(mfaChanged('auth.mfa.authenticatorReplaced', userId, meta), manager);
      return next;
    });
    if (outcome === 'expired') throw enrolmentExpired();
    if (typeof outcome !== 'string') return outcome;
    await this.audit.record(mfaFailed(userId, ip, outcome, 'replacement'));
    throw codeInvalid();
  }

  /**
   * Runs `change` after the password and then the code were right. The code is checked only with the
   * right password, so a wrong one does not use it up.
   */
  private async proven<T>(
    proof: MfaProof,
    session: SignedInSession,
    ip: string,
    step: MfaStep,
    change: (user: { id: string; email: string }, manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    const { userId } = session;
    if ((await this.factors.status(userId)) === null) throw notEnabled();
    const { valid } = await this.currentPassword.check(userId, proof.currentPassword, ip);
    if (!valid) {
      await this.audit.record(mfaFailed(userId, ip, 'wrong_password', step));
      throw passwordIncorrect();
    }
    await this.currentPassword.clear(userId);
    const counted = await this.codes.count(userId, proof.code, ip, 'change');

    type Outcome = { refused: CodeFailure } | { result: T };
    const outcome = await this.dataSource.transaction(async (manager): Promise<Outcome> => {
      const user = await lockUser(userId, manager);
      if (user === null) throw notEnabled();
      const checked = await this.factors.verify(userId, proof.code, manager);
      if (!checked.ok) return { refused: checked.reason };
      await this.codes.accept(counted, manager);
      if (checked.method === 'recoveryCode') {
        const { recoveryCodesLeft } = checked;
        const entry = mfaChanged('auth.mfa.recoveryCodeUsed', userId, { ip, recoveryCodesLeft });
        await this.audit.record(entry, manager);
      }
      return { result: await change(user, manager) };
    });
    if ('refused' in outcome) {
      await this.audit.record(mfaFailed(userId, ip, outcome.refused, step));
      throw codeInvalid();
    }
    return outcome.result;
  }
}
