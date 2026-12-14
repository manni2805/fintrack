import { ErrorCode, type MemberUpdateRequest } from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { ApiException } from '../http/api-exception.js';
import {
  HouseholdAccess,
  type HouseholdContext,
  householdNotFound,
} from './access/household-access.js';
import type { HouseholdMemberDto } from './dto/member.dto.js';

interface MemberRow {
  user_id: string;
  name: string;
  email: string;
  role: HouseholdMemberDto['role'];
  can_edit: boolean;
  joined_at: Date;
}

/** 409: the change would leave a household with members but without an admin (S13, B22). */
const lastAdmin = () => new ApiException(409, ErrorCode.LAST_ADMIN);

/**
 * Members of a household (S13, B22). The guard has resolved the caller's membership; every write
 * checks it again under the lock of the household row, so concurrent changes (two admins demoting
 * each other) are serialised and the household never loses its last admin.
 */
@Injectable()
export class MembersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: HouseholdAccess,
    private readonly audit: AuditService,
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

  /** Changes role and permission of a member (B22); the last admin cannot be demoted. */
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
      const target = await this.member(manager, householdId, memberId);
      if (changes.role === 'member' && target.role === 'admin') {
        if ((await this.counts(manager, householdId)).admins <= 1) throw lastAdmin();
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
      await this.depart(manager, householdId, userId, userId);
    });
  }

  /** Removes a member (B22). Removing oneself is leaving, with the same rules. */
  async remove(userId: string, householdId: string, memberId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.access.require(userId, householdId, 'members.remove', manager, { lock: true });
      await this.depart(manager, householdId, memberId, userId);
    });
  }

  /**
   * Ends a membership. The last member's departure deletes the household (data model:
   * household_member); the last admin cannot go while others remain. The member's active household
   * falls back to their private one, and their accounts stay in the household without an owner
   * (ADR 0011). (Their exemption shares into the household are deleted by the
   * exemption slice once `exemption_share` exists.)
   */
  private async depart(
    manager: EntityManager,
    householdId: string,
    memberId: string,
    actorId: string,
  ): Promise<void> {
    const target = await this.member(manager, householdId, memberId);
    const { total, admins } = await this.counts(manager, householdId);
    const householdDeleted = total === 1;
    if (householdDeleted) {
      await manager.query('DELETE FROM household WHERE id = $1', [householdId]);
    } else {
      if (target.role === 'admin' && admins <= 1) throw lastAdmin();
      await manager.query('DELETE FROM household_member WHERE household_id = $1 AND user_id = $2', [
        householdId,
        memberId,
      ]);
      await manager.query(
        'UPDATE account SET owner_id = NULL WHERE household_id = $1 AND owner_id = $2',
        [householdId, memberId],
      );
      await manager.query(
        `UPDATE user_preferences SET active_household_id = NULL
          WHERE user_id = $1 AND active_household_id = $2`,
        [memberId, householdId],
      );
    }
    const self = memberId === actorId;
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

  /** A member of this household, or 404 (a user of another household included). */
  private async member(
    manager: EntityManager,
    householdId: string,
    userId: string,
  ): Promise<{ role: HouseholdMemberDto['role'] }> {
    const [row] = (await manager.query(
      'SELECT role FROM household_member WHERE household_id = $1 AND user_id = $2',
      [householdId, userId],
    )) as { role: HouseholdMemberDto['role'] }[];
    if (row === undefined) throw householdNotFound();
    return row;
  }

  private async counts(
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
}
