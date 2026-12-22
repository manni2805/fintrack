import type { MemberUpdateRequest } from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import {
  type MembershipChange,
  NotificationsService,
} from '../notifications/notifications.service.js';
import {
  HouseholdAccess,
  type HouseholdContext,
  householdNotFound,
} from './access/household-access.js';
import type { HouseholdMemberDto } from './dto/member.dto.js';
import { InvitationRevocation } from './invitation-revocation.service.js';
import { MembershipEnding, lastAdmin, otherMembers } from './membership-ending.service.js';

interface MemberRow {
  user_id: string;
  name: string;
  email: string;
  role: HouseholdMemberDto['role'];
  can_edit: boolean;
  joined_at: Date;
}

/**
 * Members of a household (S13, B22). The guard has resolved the caller's membership; every write
 * checks it again under the lock of the household row, so concurrent changes (two admins demoting
 * each other) are serialised and the household never loses its last admin who can sign in.
 */
@Injectable()
export class MembersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: HouseholdAccess,
    private readonly ending: MembershipEnding,
    private readonly invitations: InvitationRevocation,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** The members in the order they joined; e-mail addresses only for admins (B22). */
  async list(
    household: HouseholdContext,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<HouseholdMemberDto[]> {
    const rows = (await manager.query(
      `SELECT m.user_id, u.name, u.email, m.role, m.can_edit, m.joined_at
         FROM household_member m JOIN app_user u ON u.id = m.user_id
        WHERE m.household_id = $1
        ORDER BY m.joined_at, m.user_id`,
      [household.householdId],
    )) as MemberRow[];
    const isAdmin = household.membership.role === 'admin';
    return rows.map((row) => ({
      userId: row.user_id,
      name: row.name,
      email: isAdmin ? row.email : null,
      role: row.role,
      canEdit: row.can_edit,
      joinedAt: row.joined_at.toISOString(),
    }));
  }

  /**
   * Changes role and permission of a member (B22); the last active admin cannot be demoted. The open
   * invitations of a demoted admin end, because only admins invite. What really changed is told to
   * the household (`householdActivity`, ADR 0026), so a retried request tells nothing again.
   */
  async update(
    userId: string,
    householdId: string,
    memberId: string,
    changes: MemberUpdateRequest,
  ): Promise<HouseholdMemberDto> {
    return this.dataSource.transaction(async (manager) => {
      const actor = await this.access.require(userId, householdId, 'members.update', manager, {
        lock: true,
      });
      const [current] = (await manager.query(
        'SELECT role, can_edit FROM household_member WHERE household_id = $1 AND user_id = $2',
        [householdId, memberId],
      )) as { role: HouseholdMemberDto['role']; can_edit: boolean }[];
      if (current === undefined) throw householdNotFound();
      const { role } = current;
      if (changes.role === 'member' && role === 'admin') {
        const { activeAdmins } = await otherMembers(manager, householdId, memberId);
        if (activeAdmins === 0) throw lastAdmin();
      }
      const meta: Record<string, string | boolean> = {};
      if (changes.role !== undefined) meta['role'] = changes.role;
      if (changes.canEdit !== undefined) meta['canEdit'] = changes.canEdit;
      // An empty body changes nothing and is not recorded, like PATCH of the household.
      if (Object.keys(meta).length > 0) {
        await manager.query(
          `UPDATE household_member
              SET role = COALESCE($3, role), can_edit = COALESCE($4, can_edit)
            WHERE household_id = $1 AND user_id = $2`,
          [householdId, memberId, changes.role ?? null, changes.canEdit ?? null],
        );
        await this.audit.record(
          {
            action: 'household.member.updated',
            actorUserId: userId,
            householdId,
            target: { type: 'app_user', id: memberId },
            meta,
          },
          manager,
        );
        if (changes.role === 'member') {
          await this.invitations.revokeOf(manager, householdId, memberId, userId, 'memberDemoted');
        }
        const told: MembershipChange[] = [];
        if (changes.role !== undefined && changes.role !== role) {
          told.push({ memberId, change: 'role', role: changes.role });
        }
        if (changes.canEdit !== undefined && changes.canEdit !== current.can_edit) {
          told.push({ memberId, change: 'canEdit', canEdit: changes.canEdit });
        }
        await this.notifications.householdActivity(manager, householdId, told, userId);
      }
      const members = await this.list(actor, manager);
      const updated = members.find((member) => member.userId === memberId);
      if (updated === undefined) throw householdNotFound();
      return updated;
    });
  }

  /** Leaves a shared household (S13); the last admin must hand over first. */
  async leave(userId: string, householdId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.access.require(userId, householdId, 'household.leave', manager, { lock: true });
      await this.ending.end(manager, householdId, userId, userId);
    });
  }

  /** Removes a member (B22). Removing oneself is leaving, with the same rules. */
  async remove(userId: string, householdId: string, memberId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.access.require(userId, householdId, 'members.remove', manager, { lock: true });
      await this.ending.end(manager, householdId, memberId, userId);
    });
  }
}
