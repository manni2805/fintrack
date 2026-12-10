import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { HouseholdContext } from './access/household-access.js';
import type { HouseholdMemberDto } from './dto/member.dto.js';

interface MemberRow {
  user_id: string;
  name: string;
  email: string;
  role: HouseholdMemberDto['role'];
  can_edit: boolean;
  joined_at: Date;
}

/** Members of a household (S13, B22); the guard has resolved the caller's membership. */
@Injectable()
export class MembersService {
  constructor(private readonly dataSource: DataSource) {}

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
}
