import { ErrorCode } from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { ApiException } from '../http/api-exception.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { endSharesOfMember, lockSharesInto } from './access/exemption-share-ending.js';
import { householdNotFound } from './access/household-access.js';
import type { HouseholdMemberDto } from './dto/member.dto.js';
import { InvitationRevocation, type RevocationReason } from './invitation-revocation.service.js';

type Role = HouseholdMemberDto['role'];

/** 409: the change would leave a household with members but without an admin (S13, B22). */
export const lastAdmin = () => new ApiException(409, ErrorCode.LAST_ADMIN);

/** Who ended a membership, and why; the shares that end with it are recorded with it. */
interface EndCause {
  actorId: string;
  reason: RevocationReason;
}

/** `meta.reason` of the household events that the deletion of an account causes. */
const ACCOUNT_DELETED = 'accountDeleted' satisfies RevocationReason;

/** The role of a member of this household, or 404 (a user of another household included). */
export async function memberRole(
  manager: EntityManager,
  householdId: string,
  userId: string,
): Promise<Role> {
  const [row] = (await manager.query(
    'SELECT role FROM household_member WHERE household_id = $1 AND user_id = $2',
    [householdId, userId],
  )) as { role: Role }[];
  if (row === undefined) throw householdNotFound();
  return row.role;
}

/** How many members a household has, and how many of them are admins. */
export async function memberCounts(
  manager: EntityManager,
  householdId: string,
): Promise<{ total: number; admins: number }> {
  const [row] = (await manager.query(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE role = 'admin')::int AS admins
       FROM household_member WHERE household_id = $1`,
    [householdId],
  )) as { total: number; admins: number }[];
  return row ?? { total: 0, admins: 0 };
}

/**
 * Ends memberships in shared households (S13, B22), always inside the caller's transaction, which
 * holds the lock of the household row (`lockHousehold`).
 */
@Injectable()
export class MembershipEnding {
  constructor(
    private readonly invitations: InvitationRevocation,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Leaving (`actorId` is the member) or being removed. The last member's departure deletes the
   * household (data model: household_member); the last admin cannot go while others remain. The
   * remaining members are told (`householdActivity`, ADR 0026), except the admin who removed.
   */
  async end(
    manager: EntityManager,
    householdId: string,
    memberId: string,
    actorId: string,
  ): Promise<void> {
    const role = await memberRole(manager, householdId, memberId);
    const { total, admins } = await memberCounts(manager, householdId);
    if (role === 'admin' && admins <= 1 && total > 1) throw lastAdmin();
    const self = memberId === actorId;
    const reason = self ? 'memberLeft' : 'memberRemoved';
    await this.invitations.revokeOf(manager, householdId, memberId, actorId, reason);
    const householdDeleted = await this.remove(manager, householdId, memberId, total, {
      actorId,
      reason,
    });
    if (!householdDeleted) {
      await this.notifications.householdActivity(
        manager,
        householdId,
        [{ memberId, change: self ? 'left' : 'removed' }],
        actorId,
      );
    }
    await this.audit.record(
      {
        action: self ? 'household.member.left' : 'household.member.removed',
        actorUserId: actorId,
        householdId,
        target: { type: 'app_user', id: memberId },
        meta: self ? { householdDeleted } : {},
      },
      manager,
    );
  }

  /**
   * The same for a member whose account is being deleted (B26, ADR 0011). Nothing refuses it: if the
   * only admin goes while others remain, the longest-standing member takes over first. The events
   * name no actor, because the user is gone once the transaction commits; `meta.reason` says why.
   * The others are told that the admin role passed on and that a member left, without a name (ADR
   * 0026).
   */
  async endForDeletedAccount(
    manager: EntityManager,
    householdId: string,
    userId: string,
  ): Promise<void> {
    const role = await memberRole(manager, householdId, userId);
    const { total, admins } = await memberCounts(manager, householdId);
    if (role === 'admin' && admins <= 1 && total > 1) {
      const promoted = await this.handOver(manager, householdId, userId);
      await this.notifications.householdActivity(
        manager,
        householdId,
        promoted.map((memberId) => ({ memberId, change: 'role', role: 'admin' })),
        userId,
      );
    }
    await this.invitations.revokeOf(manager, householdId, userId, null, ACCOUNT_DELETED);
    const householdDeleted = await this.remove(manager, householdId, userId, total);
    if (!householdDeleted) {
      await this.notifications.householdActivity(
        manager,
        householdId,
        [{ memberId: userId, change: 'left' }],
        userId,
        { anonymous: true },
      );
    }
    await this.audit.record(
      {
        action: 'household.member.left',
        householdId,
        target: { type: 'app_user', id: userId },
        meta: { householdDeleted, reason: ACCOUNT_DELETED },
      },
      manager,
    );
  }

  /**
   * Makes the longest-standing other member an admin; `can_edit` stays, as in B22. Returns who it
   * is.
   */
  private async handOver(
    manager: EntityManager,
    householdId: string,
    leavingId: string,
  ): Promise<string[]> {
    const [rows] = (await manager.query(
      `UPDATE household_member SET role = 'admin'
        WHERE household_id = $1
          AND user_id = (SELECT user_id FROM household_member
                          WHERE household_id = $1 AND user_id <> $2
                          ORDER BY joined_at, user_id LIMIT 1)
        RETURNING user_id`,
      [householdId, leavingId],
    )) as [{ user_id: string }[], number];
    for (const { user_id } of rows) {
      await this.audit.record(
        {
          action: 'household.member.updated',
          householdId,
          target: { type: 'app_user', id: user_id },
          meta: { role: 'admin', reason: ACCOUNT_DELETED },
        },
        manager,
      );
    }
    return rows.map(({ user_id }) => user_id);
  }

  /**
   * Deletes the household with its last member, otherwise the membership: the member's active
   * household falls back to their private one, their accounts stay in the household without an
   * owner (ADR 0011), their savings rates keep running without a creator (ADR 0025), and the tax
   * exemption they shared into the household is no longer shown there (ADR 0011, exception). Each
   * share that ends is recorded with the `cause`; without one, the deletion of the account says it.
   * Returns whether the household was deleted.
   */
  private async remove(
    manager: EntityManager,
    householdId: string,
    memberId: string,
    total: number,
    cause?: EndCause,
  ): Promise<boolean> {
    if (total === 1) {
      await lockSharesInto(manager, householdId);
      await manager.query('DELETE FROM household WHERE id = $1', [householdId]);
      return true;
    }
    const unshared = await endSharesOfMember(manager, householdId, memberId);
    if (cause !== undefined) await this.recordUnshared(manager, householdId, unshared, cause);
    await manager.query('DELETE FROM household_member WHERE household_id = $1 AND user_id = $2', [
      householdId,
      memberId,
    ]);
    await manager.query(
      'UPDATE account SET owner_id = NULL WHERE household_id = $1 AND owner_id = $2',
      [householdId, memberId],
    );
    // The rates keep running; their later bookings are in nobody's name (ADR 0025).
    await manager.query(
      'UPDATE rate SET created_by = NULL WHERE household_id = $1 AND created_by = $2',
      [householdId, memberId],
    );
    await manager.query(
      `UPDATE user_preferences SET active_household_id = NULL
        WHERE user_id = $1 AND active_household_id = $2`,
      [memberId, householdId],
    );
    return false;
  }

  /** Who can read the data changes with every share, so each has its event. */
  private async recordUnshared(
    manager: EntityManager,
    householdId: string,
    holderIds: string[],
    { actorId, reason }: EndCause,
  ): Promise<void> {
    for (const id of holderIds) {
      await this.audit.record(
        {
          action: 'exemption.unshared',
          actorUserId: actorId,
          householdId,
          target: { type: 'exemption_holder', id },
          meta: { reason },
        },
        manager,
      );
    }
  }
}
