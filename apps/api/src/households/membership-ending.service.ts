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

/** The same for an account that the administrator deactivates (ADR 0030). */
const ACCOUNT_DEACTIVATED = 'accountDeactivated' satisfies RevocationReason;

/** The same for one that is activated again. */
const ACCOUNT_ACTIVATED = 'accountActivated';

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

/**
 * The members of a household besides this one: how many, and how many of them can look after it. Only
 * an admin whose account is active can (ADR 0011, ADR 0030).
 */
export async function otherMembers(
  manager: EntityManager,
  householdId: string,
  memberId: string,
): Promise<{ total: number; activeAdmins: number }> {
  const [row] = (await manager.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE m.role = 'admin' AND u.deactivated_at IS NULL)::int AS active_admins
       FROM household_member m JOIN app_user u ON u.id = m.user_id
      WHERE m.household_id = $1 AND m.user_id <> $2`,
    [householdId, memberId],
  )) as { total: number; active_admins: number }[];
  return { total: row?.total ?? 0, activeAdmins: row?.active_admins ?? 0 };
}

/**
 * Ends memberships in shared households (S13, B22) and keeps somebody active in charge of them, always
 * inside the caller's transaction, which holds the lock of the household row (`lockHousehold`).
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
   * household (data model: household_member); the last active admin cannot go while others remain. The
   * remaining members are told (`householdActivity`, ADR 0026), except the admin who removed.
   */
  async end(
    manager: EntityManager,
    householdId: string,
    memberId: string,
    actorId: string,
  ): Promise<void> {
    const role = await memberRole(manager, householdId, memberId);
    const others = await otherMembers(manager, householdId, memberId);
    if (role === 'admin' && others.activeAdmins === 0 && others.total > 0) throw lastAdmin();
    const self = memberId === actorId;
    const reason = self ? 'memberLeft' : 'memberRemoved';
    await this.invitations.revokeOf(manager, householdId, memberId, actorId, reason);
    const householdDeleted = await this.remove(manager, householdId, memberId, others.total, {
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
   * only active admin goes while others remain, one of them takes over first (`handOver`). The events
   * name no actor, because the user is gone once the transaction commits; `meta.reason` says why.
   * The others are told that the admin role passed on and that a member left, without a name (ADR
   * 0026).
   */
  async endForDeletedAccount(
    manager: EntityManager,
    householdId: string,
    userId: string,
  ): Promise<void> {
    const { total } = await this.handOver(manager, householdId, userId, ACCOUNT_DELETED);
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
   * For a member whose account is being deactivated (ADR 0030): their open invitations are revoked,
   * with the administrator of the instance as the actor. If nobody active looks after the
   * household any more, the longest-standing active member becomes an admin as well. The deactivated
   * one stays an admin, and activating the account takes nothing back (`takeOverForActivated`). Without an active member
   * nothing changes. The others are told as when an account is deleted, without the reason.
   */
  async handOverForDeactivated(
    manager: EntityManager,
    householdId: string,
    userId: string,
    administratorId: string,
  ): Promise<void> {
    await this.handOver(manager, householdId, userId, ACCOUNT_DEACTIVATED);
    await this.invitations.revokeOf(
      manager,
      householdId,
      userId,
      administratorId,
      ACCOUNT_DEACTIVATED,
    );
  }

  /**
   * For an account that is active again (ADR 0030): in every shared household that nobody active looks
   * after, the person becomes an admin if they are none. Everybody there is deactivated, or the
   * deactivation of the last admin would have promoted somebody. The others are told. The caller
   * holds the locks of all households of the user (`withAccountLocked`).
   */
  async takeOverForActivated(manager: EntityManager, userId: string): Promise<void> {
    const households = (await manager.query(
      `SELECT h.id FROM household_member m JOIN household h ON h.id = m.household_id
        WHERE m.user_id = $1 AND m.role <> 'admin' AND NOT h.is_private
          AND NOT EXISTS (SELECT 1 FROM household_member o JOIN app_user u ON u.id = o.user_id
                           WHERE o.household_id = h.id AND o.role = 'admin'
                             AND u.deactivated_at IS NULL)
        ORDER BY h.id`,
      [userId],
    )) as { id: string }[];
    for (const { id } of households) {
      await manager.query(
        `UPDATE household_member SET role = 'admin' WHERE household_id = $1 AND user_id = $2`,
        [id, userId],
      );
      await this.recordPromotion(manager, id, [userId], ACCOUNT_ACTIVATED, userId);
    }
  }

  /** The events and notifications for members who became an admin without anybody choosing them. */
  private async recordPromotion(
    manager: EntityManager,
    householdId: string,
    memberIds: string[],
    reason: string,
    exceptUserId: string,
  ): Promise<void> {
    for (const id of memberIds) {
      await this.audit.record(
        {
          action: 'household.member.updated',
          householdId,
          target: { type: 'app_user', id },
          meta: { role: 'admin', reason },
        },
        manager,
      );
    }
    await this.notifications.householdActivity(
      manager,
      householdId,
      memberIds.map((memberId) => ({ memberId, change: 'role', role: 'admin' })),
      exceptUserId,
    );
  }

  /**
   * Makes the longest-standing other member an admin if this member is the only active one and
   * others remain; `can_edit` stays, as in B22. Active members come first. If a deletion leaves
   * only deactivated ones, an admin among them is enough and otherwise one of them becomes it; a
   * deactivation never promotes somebody who cannot sign in. Tells the others, and returns how many
   * they are.
   */
  private async handOver(
    manager: EntityManager,
    householdId: string,
    userId: string,
    reason: typeof ACCOUNT_DELETED | typeof ACCOUNT_DEACTIVATED,
  ): Promise<{ total: number }> {
    const role = await memberRole(manager, householdId, userId);
    const { total, activeAdmins } = await otherMembers(manager, householdId, userId);
    if (role !== 'admin' || activeAdmins > 0 || total === 0) return { total };
    const [rows] = (await manager.query(
      `UPDATE household_member SET role = 'admin'
        WHERE household_id = $1 AND role <> 'admin'
          AND user_id = (SELECT m.user_id
                           FROM household_member m JOIN app_user u ON u.id = m.user_id
                          WHERE m.household_id = $1 AND m.user_id <> $2
                            AND (u.deactivated_at IS NULL OR $3)
                          ORDER BY u.deactivated_at IS NOT NULL, m.role <> 'admin', m.joined_at, m.user_id
                          LIMIT 1)
        RETURNING user_id`,
      [householdId, userId, reason === ACCOUNT_DELETED],
    )) as [{ user_id: string }[], number];
    const promoted = rows.map(({ user_id }) => user_id);
    await this.recordPromotion(manager, householdId, promoted, reason, userId);
    return { total };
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
    others: number,
    cause?: EndCause,
  ): Promise<boolean> {
    if (others === 0) {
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
