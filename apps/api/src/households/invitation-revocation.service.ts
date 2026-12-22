import { Inject, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { CLOCK, type Clock } from '../common/clock.js';

/** `meta.reason` of the events: why the sender no longer looks after the household. */
export type RevocationReason =
  'memberLeft' | 'memberRemoved' | 'memberDemoted' | 'accountDeleted' | 'accountDeactivated';

/**
 * Only active admins invite, so an invitation ends when its sender is no longer one (ADR 0011). The
 * sender may still know the link; without this a removed admin could come back in with it, and a
 * deactivated one with a new account.
 */
@Injectable()
export class InvitationRevocation {
  constructor(
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Revokes the open invitations of `senderId` into this household, inside the caller's
   * transaction, which holds the lock of the household row: nobody accepts or creates one meanwhile.
   * Who waits for the lock to create or renew one reads their membership after it, and is refused.
   * `actorId` is null if the sender's account is being deleted.
   */
  async revokeOf(
    manager: EntityManager,
    householdId: string,
    senderId: string,
    actorId: string | null,
    reason: RevocationReason,
  ): Promise<void> {
    const [rows] = (await manager.query(
      `UPDATE household_invitation SET revoked_at = $3
        WHERE household_id = $1 AND created_by = $2
          AND revoked_at IS NULL AND accepted_at IS NULL AND expires_at > $3
        RETURNING id`,
      [householdId, senderId, this.clock.now()],
    )) as [{ id: string }[], number];
    for (const { id } of rows) {
      await this.audit.record(
        {
          action: 'invitation.household.revoked',
          actorUserId: actorId,
          householdId,
          target: { type: 'household_invitation', id },
          meta: { reason },
        },
        manager,
      );
    }
  }
}
