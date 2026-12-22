import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SessionService } from '../../auth/session/session.service.js';
import type { AdminUserDto, AdminUserSummaryDto } from './admin-user.dto.js';
import { userNotFound } from './admin-user-errors.js';

interface UserRow {
  id: string;
  name: string;
  email: string;
  created_at: Date;
  last_sign_in_at: Date | null;
  mfa_enabled: boolean;
  is_instance_admin: boolean;
  deactivated: boolean;
}

const USER_COLUMNS = `
  u.id, u.name, u.email, u.created_at, u.last_sign_in_at,
  EXISTS (SELECT 1 FROM user_totp t WHERE t.user_id = u.id AND t.confirmed_at IS NOT NULL)
    AS mfa_enabled,
  EXISTS (SELECT 1 FROM instance_settings s WHERE s.admin_user_id = u.id) AS is_instance_admin,
  u.deactivated_at IS NOT NULL AS deactivated`;

const toSummary = (row: UserRow): AdminUserSummaryDto => ({
  id: row.id,
  name: row.name,
  email: row.email,
  createdAt: row.created_at.toISOString(),
  lastSignInAt: row.last_sign_in_at?.toISOString() ?? null,
  mfaEnabled: row.mfa_enabled,
  isInstanceAdmin: row.is_instance_admin,
  deactivated: row.deactivated,
});

/** What the administrator sees of the users (S31, S32). Never anything of their households. */
@Injectable()
export class AdminUsersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly sessions: SessionService,
  ) {}

  /** Every account: the active ones first, then in the order they were created. */
  async list(): Promise<AdminUserSummaryDto[]> {
    const rows = (await this.dataSource.query(
      `SELECT ${USER_COLUMNS} FROM app_user u
        ORDER BY u.deactivated_at IS NOT NULL, u.created_at, u.id`,
    )) as UserRow[];
    return rows.map(toSummary);
  }

  /** One account; 404 if it does not exist. */
  async get(userId: string): Promise<AdminUserDto> {
    const [row] = (await this.dataSource.query(
      `SELECT ${USER_COLUMNS}, u.password_hash IS NOT NULL AS has_password,
              (SELECT count(*)::int FROM household_member m WHERE m.user_id = u.id)
                AS household_count
         FROM app_user u WHERE u.id = $1`,
      [userId],
    )) as (UserRow & { has_password: boolean; household_count: number })[];
    if (row === undefined) throw userNotFound();
    return {
      ...toSummary(row),
      signInMethod: row.has_password ? 'password' : null,
      sessionCount: await this.sessions.countSignedIn(userId),
      householdCount: row.household_count,
    };
  }
}
