import {
  ErrorCode,
  HOUSEHOLD_NAME_TAKEN,
  type HouseholdSharing,
  type HouseholdUpdateRequest,
} from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service.js';
import { lockUser } from '../auth/sign-in/lock-user.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { uuidv7 } from '../common/uuid.js';
import { ApiException } from '../http/api-exception.js';
import { lockSharesInto } from './access/exemption-share-ending.js';
import { HouseholdAccess, authorize, householdNotFound } from './access/household-access.js';
import type { HouseholdDetailDto, HouseholdSummaryDto } from './dto/household.dto.js';

interface HouseholdRow {
  id: string;
  name: string | null;
  is_private: boolean;
  role: HouseholdSummaryDto['role'];
  can_edit: boolean;
  member_count: number;
  time_zone: string;
  share_goals: boolean;
  share_rates: boolean;
  share_balances: boolean;
  share_exemption: boolean;
  created_at: Date;
}

/** The household columns plus the user's role and the member count, for `user_id = $1`. */
const HOUSEHOLD_SELECT = `
  SELECT h.id, h.name, h.is_private, m.role, m.can_edit,
         (SELECT count(*)::int FROM household_member c WHERE c.household_id = h.id) AS member_count,
         h.time_zone,
         h.share_goals, h.share_rates, h.share_balances, h.share_exemption, h.created_at
    FROM household_member m
    JOIN household h ON h.id = m.household_id
   WHERE m.user_id = $1`;

const summaryOf = (row: HouseholdRow): HouseholdSummaryDto => ({
  id: row.id,
  name: row.name,
  isPrivate: row.is_private,
  role: row.role,
  canEdit: row.can_edit,
  memberCount: row.member_count,
  timeZone: row.time_zone,
});

const detailOf = (row: HouseholdRow): HouseholdDetailDto => ({
  ...summaryOf(row),
  shareGoals: row.share_goals,
  shareRates: row.share_rates,
  shareBalances: row.share_balances,
  shareExemption: row.share_exemption,
  createdAt: row.created_at.toISOString(),
});

/** The sharing switches and their columns. */
const SHARING_COLUMNS = {
  shareGoals: 'share_goals',
  shareRates: 'share_rates',
  shareBalances: 'share_balances',
  shareExemption: 'share_exemption',
} as const satisfies Record<keyof HouseholdSharing, string>;
const SHARING_FIELDS = Object.keys(SHARING_COLUMNS) as (keyof HouseholdSharing)[];

/** 400 with the field error of B18/B19: the user already has a household of that name. */
export const nameTaken = () =>
  new ApiException(
    400,
    ErrorCode.VALIDATION_FAILED,
    {},
    { name: { code: HOUSEHOLD_NAME_TAKEN, params: {} } },
  );

/**
 * Households of the signed-in user (B17, B18, S13). Every query is scoped by the user's
 * memberships; the central guard has checked `:hid` before a household route gets here.
 */
@Injectable()
export class HouseholdsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: HouseholdAccess,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** The user's households: the private one first, then by creation. */
  async list(userId: string): Promise<HouseholdSummaryDto[]> {
    const rows = (await this.dataSource.query(
      `${HOUSEHOLD_SELECT} ORDER BY h.is_private DESC, h.created_at, h.id`,
      [userId],
    )) as HouseholdRow[];
    return rows.map(summaryOf);
  }

  /** One household of the user as in the list; 404 if the user is not a member. */
  async summary(
    userId: string,
    householdId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<HouseholdSummaryDto> {
    return summaryOf(await this.row(userId, householdId, manager));
  }

  /** One household of the user with its sharing switches; 404 if the user is not a member. */
  async detail(
    userId: string,
    householdId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<HouseholdDetailDto> {
    return detailOf(await this.row(userId, householdId, manager));
  }

  private async row(
    userId: string,
    householdId: string,
    manager: EntityManager,
  ): Promise<HouseholdRow> {
    const [row] = (await manager.query(`${HOUSEHOLD_SELECT} AND h.id = $2`, [
      userId,
      householdId,
    ])) as HouseholdRow[];
    if (row === undefined) throw householdNotFound();
    return row;
  }

  /**
   * Creates a shared household (B18): the creator becomes its admin with `can_edit`, and it becomes
   * the active household. The user row is locked so two concurrent requests cannot both pass the
   * name check.
   */
  async create(userId: string, name: string): Promise<HouseholdDetailDto> {
    return this.dataSource.transaction(async (manager) => {
      if ((await lockUser(userId, manager)) === null) {
        throw new ApiException(401, ErrorCode.UNAUTHENTICATED);
      }
      await this.assertNameFree(manager, userId, name);
      const now = this.clock.now();
      const id = uuidv7(now);
      await manager.query(
        `INSERT INTO household (id, name, is_private, created_by, created_at)
         VALUES ($1, $2, false, $3, $4)`,
        [id, name, userId, now],
      );
      await manager.query(
        `INSERT INTO household_member (household_id, user_id, role, can_edit, joined_at)
         VALUES ($1, $2, 'admin', true, $3)`,
        [id, userId, now],
      );
      await manager.query(
        'UPDATE user_preferences SET active_household_id = $2, updated_at = $3 WHERE user_id = $1',
        [userId, id, now],
      );
      await this.audit.record(
        {
          action: 'household.created',
          actorUserId: userId,
          householdId: id,
          target: { type: 'household', id },
        },
        manager,
      );
      return this.detail(userId, id, manager);
    });
  }

  /**
   * B18/B19: a name must differ, without regard to case, from the names of the user's other
   * households (an application check, data model: household).
   */
  async assertNameFree(
    manager: EntityManager,
    userId: string,
    name: string,
    exceptHouseholdId: string | null = null,
  ): Promise<void> {
    const [row] = (await manager.query(
      `SELECT EXISTS (
         SELECT 1 FROM household_member m JOIN household h ON h.id = m.household_id
          WHERE m.user_id = $1 AND lower(h.name) = lower($2) AND h.id IS DISTINCT FROM $3
       ) AS taken`,
      [userId, name, exceptHouseholdId],
    )) as { taken: boolean }[];
    if (row?.taken === true) throw nameTaken();
  }
  /**
   * Renames the household, changes its time zone and switches sharing (B19, S13). The guard has
   * checked `household.rename`, which every admin has, also in the private household; under the lock of the household row the membership is checked again, and
   * `household.changeSharing` when a switch is sent (never in the private household).
   */
  async update(
    userId: string,
    householdId: string,
    changes: HouseholdUpdateRequest,
  ): Promise<HouseholdDetailDto> {
    return this.dataSource.transaction(async (manager) => {
      const { membership } = await this.access.require(
        userId,
        householdId,
        'household.rename',
        manager,
        {
          lock: true,
        },
      );
      const switches = SHARING_FIELDS.filter((field) => changes[field] !== undefined);
      if (switches.length > 0) authorize(membership, 'household.changeSharing');
      if (changes.name !== undefined) {
        // The same lock as `create`: two requests of one user never both pass the name check.
        await manager.query('SELECT 1 FROM app_user WHERE id = $1 FOR NO KEY UPDATE', [userId]);
        await this.assertNameFree(manager, userId, changes.name, householdId);
      }
      const sets: string[] = [];
      const values: unknown[] = [householdId];
      if (changes.name !== undefined) {
        values.push(changes.name);
        sets.push(`name = $${values.length}`);
      }
      if (changes.timeZone !== undefined) {
        values.push(changes.timeZone);
        sets.push(`time_zone = $${values.length}`);
      }
      for (const field of switches) {
        values.push(changes[field]);
        sets.push(`${SHARING_COLUMNS[field]} = $${values.length}`);
      }
      if (sets.length > 0) {
        await manager.query(`UPDATE household SET ${sets.join(', ')} WHERE id = $1`, values);
        const meta: Record<string, boolean> = { renamed: changes.name !== undefined };
        if (changes.timeZone !== undefined) meta['timeZoneChanged'] = true;
        for (const field of switches) meta[field] = changes[field] === true;
        await this.audit.record(
          {
            action: 'household.updated',
            actorUserId: userId,
            householdId,
            target: { type: 'household', id: householdId },
            meta,
          },
          manager,
        );
      }
      return this.detail(userId, householdId, manager);
    });
  }

  /** Dissolves a shared household with its memberships and invitations (S13). */
  async dissolve(userId: string, householdId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.access.require(userId, householdId, 'household.dissolve', manager, { lock: true });
      const [row] = (await manager.query(
        'SELECT count(*)::int AS count FROM household_member WHERE household_id = $1',
        [householdId],
      )) as { count: number }[];
      await lockSharesInto(manager, householdId);
      await manager.query('DELETE FROM household WHERE id = $1', [householdId]);
      await this.audit.record(
        {
          action: 'household.dissolved',
          actorUserId: userId,
          householdId,
          target: { type: 'household', id: householdId },
          meta: { memberCount: row?.count ?? 0 },
        },
        manager,
      );
    });
  }
}
