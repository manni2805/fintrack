import { ErrorCode } from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ApiException, fieldError } from '../../http/api-exception.js';
import { fieldErrorCode } from '../../http/validation.js';
import { MfaCodeCheck } from '../mfa/mfa-code-check.service.js';
import { MfaCodeLimiter } from '../mfa/mfa-code-limiter.js';
import { codeInvalid, passwordIncorrect } from '../mfa/mfa-errors.js';
import { type CodeFailure, SecondFactorService } from '../mfa/second-factor.service.js';
import { CurrentPasswordService } from '../password/current-password.service.js';
import type { SignedInSession } from '../session/auth.guard.js';
import { SessionService } from '../session/session.service.js';
import { lockUserWithPassword } from '../sign-in/lock-user.js';

/** Why a proof was refused; only for the audit log. */
export type ProofFailure = CodeFailure | 'wrong_password';

export interface ProofRequest {
  /** What the user typed; the code only with a second factor, otherwise it is ignored. */
  proof: { currentPassword: string; code?: string };
  session: SignedInSession;
  ip: string;
  /** Writes the audit event of the action. Nobody proved to be the user, so without an actor. */
  recordFailure(reason: ProofFailure): Promise<void>;
}

/** Inside the transaction of the action; `null`, or why it must not happen. */
export type ConfirmProof = (manager: EntityManager) => Promise<CodeFailure | null>;

/** The second factor is on and the request has no code: what a DTO answers that requires it. */
const codeMissing = () => fieldError('code', fieldErrorCode('isString'));

/**
 * Proves that a sensitive request comes from the signed-in user: the current password and, with a
 * second factor, a code (ADR 0024, ADR 0030). A stolen session alone is not enough.
 */
@Injectable()
export class IdentityProof {
  constructor(
    private readonly currentPassword: CurrentPasswordService,
    private readonly factors: SecondFactorService,
    private readonly codes: MfaCodeLimiter,
    private readonly codeCheck: MfaCodeCheck,
    private readonly sessions: SessionService,
  ) {}

  /**
   * Runs `action` after the proof. The order: a missing code, without counting an attempt; then the
   * password; only with the right one the code.
   *
   * `action` opens its transaction, takes its locks up to the one of the user, calls `confirm` before
   * it changes anything and returns what that said, with nothing changed unless it is `null`. The
   * password takes a while and the locks may have to be waited for, so `confirm` checks again. It
   * also uses up the code, which is undone if the transaction rolls back.
   */
  async require(
    { proof, session, ip, recordFailure }: ProofRequest,
    action: (confirm: ConfirmProof) => Promise<CodeFailure | null>,
  ): Promise<void> {
    const { userId } = session;
    const { currentPassword, code } = proof;
    const needsCode = (await this.factors.status(userId)) !== null;
    if (needsCode && code === undefined) throw codeMissing();

    const { user, valid } = await this.currentPassword.check(userId, currentPassword, ip);
    if (!valid) {
      await recordFailure('wrong_password');
      throw passwordIncorrect();
    }
    await this.currentPassword.clear(userId);
    const counted =
      needsCode && code !== undefined
        ? { code, attempt: await this.codes.count(userId, code, ip, 'change') }
        : null;

    let confirmed = false;
    const refused = await action(async (manager) => {
      confirmed = true;
      await this.assertUnchanged(session, user.passwordChangedAt, manager);
      return counted === null
        ? null
        : this.codeCheck.use(counted.code, counted.attempt, ip, manager);
    });
    if (!confirmed) throw new Error('The action ended without confirming the proof');
    if (refused !== null) {
      await recordFailure(refused);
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
    if ((await lockUserWithPassword(session.userId, passwordChangedAt, manager)) === null) {
      throw passwordIncorrect();
    }
  }
}
