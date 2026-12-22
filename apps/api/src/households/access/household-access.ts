import {
  ErrorCode,
  type HouseholdAction as Action,
  type HouseholdMembership,
  type PermissionContext,
  householdPermission,
} from '@fintrack/shared';
import {
  type ExecutionContext,
  Injectable,
  SetMetadata,
  createParamDecorator,
} from '@nestjs/common';
import type { Request } from 'express';
import { DataSource, type EntityManager } from 'typeorm';
import { ApiException } from '../../http/api-exception.js';

/** Metadata key of `@HouseholdAction()`. */
export const HOUSEHOLD_ACTION = 'fintrack:householdAction';

/** What a route does: at least one action. */
export type HouseholdActions = readonly [Action, ...Action[]];

/**
 * Declares what a route under `/api/households/:hid/…` does (an action of the permission policy
 * in `@fintrack/shared`), or several that the user must all be allowed. The central `HouseholdGuard`
 * refuses every `:hid` route without it.
 */
export const HouseholdAction = (...actions: HouseholdActions) =>
  SetMetadata(HOUSEHOLD_ACTION, actions);

/** The household of a request, resolved once by the guard for the signed-in user. */
export interface HouseholdContext {
  householdId: string;
  userId: string;
  membership: HouseholdMembership;
}

const HOUSEHOLD = Symbol('fintrack:household');
type RequestWithHousehold = Request & { [HOUSEHOLD]?: HouseholdContext };

/** Stores the context the guard resolved on the request. */
export function attachHousehold(request: Request, context: HouseholdContext): void {
  (request as RequestWithHousehold)[HOUSEHOLD] = context;
}

/** The household of a route behind `@HouseholdAction()`. */
export const CurrentHousehold = createParamDecorator(
  (_data: unknown, context: ExecutionContext): HouseholdContext => {
    const household = context.switchToHttp().getRequest<RequestWithHousehold>()[HOUSEHOLD];
    if (household === undefined) {
      throw new Error('@CurrentHousehold() used on a route without @HouseholdAction()');
    }
    return household;
  },
);

/** 404: another household's data, or data the user cannot see – never 403 (no existence oracle). */
export const householdNotFound = () => new ApiException(404, ErrorCode.NOT_FOUND);
/** 403: visible to the member, but not permitted (ADR 0011). */
export const forbidden = () => new ApiException(403, ErrorCode.FORBIDDEN);

/** Throws 404 or 403 unless the policy allows every action; 404 wins, so nothing hidden shows. */
export function authorize(
  membership: HouseholdMembership,
  actions: Action | readonly Action[],
  context: PermissionContext = {},
): void {
  const decisions = [actions]
    .flat()
    .map((action) => householdPermission(membership, action, context));
  if (decisions.includes('hide')) throw householdNotFound();
  if (decisions.includes('forbid')) throw forbidden();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An id in a path that is no UUID is like one that does not exist (404). */
export const isUuid = (id: string) => UUID.test(id);

/** The columns of `household h` and `household_member m` that `membershipOf` reads. */
export const MEMBERSHIP_COLUMNS = `h.is_private, m.role, m.can_edit,
              h.share_goals, h.share_rates, h.share_balances, h.share_exemption`;

export interface MembershipRow {
  is_private: boolean;
  role: HouseholdMembership['role'];
  can_edit: boolean;
  share_goals: boolean;
  share_rates: boolean;
  share_balances: boolean;
  share_exemption: boolean;
}

export const membershipOf = (row: MembershipRow): HouseholdMembership => ({
  isPrivate: row.is_private,
  role: row.role,
  canEdit: row.can_edit,
  shareGoals: row.share_goals,
  shareRates: row.share_rates,
  shareBalances: row.share_balances,
  shareExemption: row.share_exemption,
});

/**
 * Locks the household until the transaction of `manager` ends. It is a statement of its own: in READ
 * COMMITTED a statement that waits for a row lock still reads the other tables as of its start, so a
 * membership read together with the lock could be stale. Read the membership in the next statement,
 * which takes a new snapshot after the lock is held.
 */
export async function lockHousehold(manager: EntityManager, householdId: string): Promise<void> {
  await manager.query('SELECT 1 FROM household WHERE id = $1 FOR UPDATE', [householdId]);
}

/**
 * Locks several households in the one order every transaction keeps, by id, so no two wait for each
 * other. PostgreSQL compares UUIDs by their bytes, as the strings in lower case do.
 */
export async function lockHouseholds(
  manager: EntityManager,
  householdIds: readonly string[],
): Promise<void> {
  for (const id of [...new Set(householdIds.map((value) => value.toLowerCase()))].sort()) {
    await lockHousehold(manager, id);
  }
}

/**
 * Scoped access to households (ADR 0011): the only way to learn the user's membership, always by
 * household id **and** user id. The guard uses it once per request; write services use it again
 * inside their transaction with `lock`, so concurrent changes of memberships (two admins demoting
 * each other) are serialised on the household row.
 */
@Injectable()
export class HouseholdAccess {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * The user's membership in the household, or `null` if the user is not a member (or the id is
   * not a UUID). With `lock`, the household row is locked until the caller's transaction ends, and
   * the membership is read after the lock is held.
   *
   * A deactivated account has none (ADR 0030). No session lets it in, but a request that waited for
   * the lock while the account was deactivated must not change anything behind that.
   */
  async membership(
    userId: string,
    householdId: string,
    manager: EntityManager = this.dataSource.manager,
    options: { lock?: boolean } = {},
  ): Promise<HouseholdMembership | null> {
    if (!isUuid(householdId)) return null;
    if (options.lock === true) await lockHousehold(manager, householdId);
    const [row] = (await manager.query(
      `SELECT ${MEMBERSHIP_COLUMNS}
         FROM household h
         JOIN household_member m ON m.household_id = h.id AND m.user_id = $2
         JOIN app_user u ON u.id = m.user_id AND u.deactivated_at IS NULL
        WHERE h.id = $1`,
      [householdId, userId],
    )) as MembershipRow[];
    return row === undefined ? null : membershipOf(row);
  }

  /** The household context for the actions: 404 for non-members and hidden areas, 403 if forbidden. */
  async require(
    userId: string,
    householdId: string,
    actions: Action | readonly Action[],
    manager: EntityManager = this.dataSource.manager,
    options: { lock?: boolean } = {},
  ): Promise<HouseholdContext> {
    const membership = await this.membership(userId, householdId, manager, options);
    if (membership === null) throw householdNotFound();
    authorize(membership, actions);
    // As stored: a UUID in the path may be in upper case.
    return { householdId: householdId.toLowerCase(), userId, membership };
  }
}
