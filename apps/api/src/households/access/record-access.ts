import type { HouseholdAction } from '@fintrack/shared';
import {
  type ExecutionContext,
  Injectable,
  SetMetadata,
  createParamDecorator,
} from '@nestjs/common';
import type { Request } from 'express';
import { DataSource, type EntityManager } from 'typeorm';
import {
  type HouseholdContext,
  MEMBERSHIP_COLUMNS,
  type MembershipRow,
  authorize,
  householdNotFound,
  isUuid,
  lockHousehold,
  membershipOf,
} from './household-access.js';

/**
 * The records that have a short path (`/api/accounts/:id`): their table, the column of the owner for
 * the records that have one (only accounts, ADR 0011), and a condition for records that can be
 * deleted and restored: a deleted booking or usage is like a missing one, except for restoring it. Every
 * table has `household_id`. Exemption records live only in private households, whose one member
 * is the managing user.
 */
const RECORDS: Record<
  | 'account'
  | 'goal'
  | 'rate'
  | 'booking'
  | 'restorableBooking'
  | 'person'
  | 'exemptionHolder'
  | 'exemptionYear'
  | 'exemptionOrder'
  | 'exemptionUsage'
  | 'restorableExemptionUsage',
  { table: string; ownerColumn?: string; condition?: string }
> = {
  account: { table: 'account', ownerColumn: 'owner_id' },
  goal: { table: 'goal' },
  rate: { table: 'rate' },
  booking: { table: 'booking', condition: 'r.deleted_at IS NULL' },
  restorableBooking: { table: 'booking' },
  person: { table: 'person' },
  exemptionHolder: { table: 'exemption_holder' },
  exemptionYear: { table: 'exemption_year' },
  exemptionOrder: { table: 'exemption_order' },
  exemptionUsage: { table: 'exemption_usage', condition: 'r.deleted_at IS NULL' },
  restorableExemptionUsage: { table: 'exemption_usage' },
};
export type HouseholdRecord = keyof typeof RECORDS;

/** Metadata key of `@RecordAction()`. */
export const RECORD_ACTION = 'fintrack:recordAction';

export interface RecordRule {
  record: HouseholdRecord;
  actions: readonly [HouseholdAction, ...HouseholdAction[]];
}

/**
 * Declares which record the `:id` of a short path names and what the route does with it (actions of
 * the permission policy; the user needs all of them). The central `RecordGuard` refuses every short
 * path without it.
 */
export const RecordAction = (record: HouseholdRecord, ...actions: RecordRule['actions']) =>
  SetMetadata(RECORD_ACTION, { record, actions } satisfies RecordRule);

/** The record of a request and its household, resolved once by the guard for the signed-in user. */
export interface RecordContext extends HouseholdContext {
  record: HouseholdRecord;
  recordId: string;
  ownsAccount: boolean;
}

const RECORD = Symbol('fintrack:record');
type RequestWithRecord = Request & { [RECORD]?: RecordContext };

/** Stores the context the guard resolved on the request. */
export function attachRecord(request: Request, context: RecordContext): void {
  (request as RequestWithRecord)[RECORD] = context;
}

/** The record of a route behind `@RecordAction()`. */
export const CurrentRecord = createParamDecorator(
  (_data: unknown, context: ExecutionContext): RecordContext => {
    const record = context.switchToHttp().getRequest<RequestWithRecord>()[RECORD];
    if (record === undefined) {
      throw new Error('@CurrentRecord() used on a route without @RecordAction()');
    }
    return record;
  },
);

type RecordRow = MembershipRow & { id: string; household_id: string; owned: boolean };

/**
 * Scoped access to single records (ADR 0011): finds the household of a record only together with the
 * membership of the user in it. A record of another household is therefore like a missing one.
 */
@Injectable()
export class RecordAccess {
  constructor(private readonly dataSource: DataSource) {}

  /** The record and its household: 404 for non-members and hidden areas, 403 if forbidden. */
  async require(
    userId: string,
    recordId: string,
    { record, actions }: RecordRule,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<RecordContext> {
    if (!isUuid(recordId)) throw householdNotFound();
    const { table, ownerColumn, condition = 'true' } = RECORDS[record];
    const owned = ownerColumn === undefined ? 'false' : `r.${ownerColumn} IS NOT DISTINCT FROM $2`;
    const [row] = (await manager.query(
      `SELECT r.id, r.household_id, ${owned} AS owned,
              ${MEMBERSHIP_COLUMNS}
         FROM ${table} r
         JOIN household h ON h.id = r.household_id
         JOIN household_member m ON m.household_id = h.id AND m.user_id = $2
        WHERE r.id = $1 AND ${condition}`,
      [recordId, userId],
    )) as RecordRow[];
    if (row === undefined) throw householdNotFound();
    const membership = membershipOf(row);
    authorize(membership, actions, { ownsAccount: row.owned });
    return {
      record,
      recordId: row.id,
      householdId: row.household_id,
      userId,
      membership,
      ownsAccount: row.owned,
    };
  }

  /**
   * The same check inside the transaction of a write: first the lock of the household, then the
   * record and the membership as they are now, for one action or all of a list. 404 if the record
   * was deleted during the wait.
   */
  async requireLocked(
    context: RecordContext,
    action: HouseholdAction | RecordRule['actions'],
    manager: EntityManager,
  ): Promise<RecordContext> {
    await lockHousehold(manager, context.householdId);
    const actions: RecordRule['actions'] = typeof action === 'string' ? [action] : action;
    return this.require(
      context.userId,
      context.recordId,
      { record: context.record, actions },
      manager,
    );
  }
}
