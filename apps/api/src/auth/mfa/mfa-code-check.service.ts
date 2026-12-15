import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditService } from '../../audit/audit.service.js';
import { mfaChanged } from './mfa-audit.js';
import { type CountedCode, MfaCodeLimiter } from './mfa-code-limiter.js';
import { type CodeFailure, SecondFactorService } from './second-factor.service.js';

/**
 * Uses up a counted code of the second factor (ADR 0024), the same way for the sign-in and for
 * everything else that asks for one.
 */
@Injectable()
export class MfaCodeCheck {
  constructor(
    private readonly factors: SecondFactorService,
    private readonly codes: MfaCodeLimiter,
    private readonly audit: AuditService,
  ) {}

  /**
   * Inside the caller's transaction, which holds the lock of the user's row. A right code is used
   * up and taken off the limits, and a recovery code is recorded; all of it is undone if the
   * transaction rolls back. Returns `null`, or why the code was refused: the caller records that
   * outside the transaction.
   */
  async use(
    code: string,
    counted: CountedCode,
    ip: string,
    manager: EntityManager,
  ): Promise<CodeFailure | null> {
    const { userId } = counted;
    const checked = await this.factors.verify(userId, code, manager);
    if (!checked.ok) return checked.reason;
    await this.codes.accept(counted, manager);
    if (checked.method === 'recoveryCode') {
      const { recoveryCodesLeft } = checked;
      const entry = mfaChanged('auth.mfa.recoveryCodeUsed', userId, { ip, recoveryCodesLeft });
      await this.audit.record(entry, manager);
    }
    return null;
  }
}
