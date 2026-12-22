import { Injectable } from '@nestjs/common';
import { AuditService } from '../../audit/audit.service.js';
import type { IdentityProofRequestDto } from '../../auth/proof/identity-proof-request.dto.js';
import { type ConfirmProof, IdentityProof } from '../../auth/proof/identity-proof.service.js';
import type { SignedInSession } from '../../auth/session/auth.guard.js';

/** What needs the proof, as `meta.action` of the audit event. */
export type ProvenAction = 'passwordResetLink' | 'mfaReset' | 'deletion' | 'transfer';

export interface ProvenRequest {
  /** Whom the action is about. */
  userId: string;
  admin: SignedInSession;
  proof: IdentityProofRequestDto;
  ip: string;
}

/**
 * The proof for what opens the way into an account of somebody else or cannot be undone (ADR 0030):
 * the password of the administrator and, with a second factor, a code.
 */
@Injectable()
export class AdministratorProof {
  constructor(
    private readonly proof: IdentityProof,
    private readonly audit: AuditService,
  ) {}

  /** `IdentityProof.require` with the audit event of the administration. */
  require(
    name: ProvenAction,
    { userId, admin, proof, ip }: ProvenRequest,
    action: (confirm: ConfirmProof) => ReturnType<ConfirmProof>,
  ): Promise<void> {
    return this.proof.require(
      {
        proof,
        session: admin,
        ip,
        // Nobody proved to be the administrator, so the event has no actor.
        recordFailure: (reason) =>
          this.audit.record({
            action: 'admin.proof.failed',
            target: { type: 'app_user', id: userId },
            meta: { ip, reason, action: name },
          }),
      },
      action,
    );
  }
}
