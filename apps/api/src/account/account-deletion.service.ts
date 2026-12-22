import { Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { AuditService } from '../audit/audit.service.js';
import { IdentityProof } from '../auth/proof/identity-proof.service.js';
import type { SignedInSession } from '../auth/session/auth.guard.js';
import { clientAddress } from '../http/client-address.js';
import { AccountRemoval, stillAdministrator } from './account-removal.service.js';
import type { AccountDeletionRequestDto } from './dto/account-deletion-request.dto.js';

/**
 * Deleting the own account (B26): asks for the proof that the request comes from the user and leaves
 * the rest to `AccountRemoval`.
 */
@Injectable()
export class AccountDeletionService {
  constructor(
    private readonly removal: AccountRemoval,
    private readonly proof: IdentityProof,
    private readonly audit: AuditService,
  ) {}

  /**
   * The administrator is refused first, because the deletion can never succeed: without counting an
   * attempt. `AccountRemoval` asks again under its locks.
   */
  async delete(
    dto: AccountDeletionRequestDto,
    session: SignedInSession,
    request: Request,
  ): Promise<void> {
    const { userId } = session;
    const ip = clientAddress(request);
    if (await this.removal.isAdministrator(userId)) throw stillAdministrator();
    await this.proof.require(
      {
        proof: dto,
        session,
        ip,
        // Nobody proved to be the user, so the event has no actor (as `auth.mfa.failed`).
        recordFailure: (reason) =>
          this.audit.record({
            action: 'auth.account.deletionFailed',
            target: { type: 'app_user', id: userId },
            meta: { ip, reason },
          }),
      },
      (confirm) => this.removal.remove(userId, ip, confirm),
    );
  }
}
