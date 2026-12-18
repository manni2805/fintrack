import { isDeepStrictEqual } from 'node:util';
import {
  ACCOUNT_UNKNOWN,
  ErrorCode,
  GOALS_PER_HOUSEHOLD,
  GOAL_NAME_TAKEN,
  type GoalCreateRequest,
  type GoalUpdateRequest,
  type HouseholdMembership,
  canPerform,
} from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { Account } from '../accounts/account.entity.js';
import { assertClientId } from '../common/client-id.js';
import { CLOCK, type Clock } from '../common/clock.js';
import { violatedUniqueConstraint } from '../database/unique-violation.js';
import {
  HouseholdAccess,
  type HouseholdContext,
  householdNotFound,
} from '../households/access/household-access.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { RecordAccess, type RecordContext } from '../households/access/record-access.js';
import { ApiException, fieldError } from '../http/api-exception.js';
import type { GoalDto } from './dto/goal.dto.js';
import { plainRepeatRule } from './dto/repeat-rule.dto.js';
import { Goal } from './goal.entity.js';
import { NO_RATES, type SavedGoal, readSavedGoal, readSavedGoals } from './saved-goals.js';

/** Which account holds the money is part of the balances, not of the goals (ADR 0011). */
const seesAccounts = (membership: HouseholdMembership) => canPerform(membership, 'accounts.read');

/**
 * The response for one member: without the account if they may not read the accounts, without the
 * rates if they may not read the rates.
 */
export const goalDto = (
  { goal, savedCents, rates }: SavedGoal,
  membership: HouseholdMembership,
): GoalDto => ({
  id: goal.id,
  householdId: goal.householdId,
  accountId: seesAccounts(membership) ? goal.accountId : null,
  name: goal.name,
  icon: goal.icon,
  targetCents: goal.targetCents,
  dueDate: goal.dueDate,
  repeatRule: goal.repeatRule,
  cycleNo: goal.cycleNo,
  savedCents,
  rates: canPerform(membership, 'rates.read') ? rates : null,
  createdAt: goal.createdAt.toISOString(),
});

const idConflict = () => new ApiException(409, ErrorCode.ID_CONFLICT);

/** What a write that broke a unique rule means; the index decides about names. */
function goalWriteError(error: unknown): unknown {
  switch (violatedUniqueConstraint(error)) {
    case 'uq_goal_household_id_lower_name':
      return fieldError('name', GOAL_NAME_TAKEN);
    // The id exists in another household; inside this one the service has looked already.
    case 'pk_goal':
      return idConflict();
    default:
      return error;
  }
}

/** The values of a goal that the user chooses. */
type GoalValues = Pick<
  Goal,
  'accountId' | 'name' | 'icon' | 'targetCents' | 'dueDate' | 'repeatRule'
>;

/**
 * Whether a request repeats the one that created the goal: the same user sends the values that are
 * stored (ADR 0017). Somebody who can no longer read the accounts still gets their goal, but the
 * account they sent is not compared: the answer would tell which account holds the money now.
 */
function isRepeated(
  { accountId, name, icon, targetCents, dueDate, repeatRule, createdBy }: Goal,
  values: GoalValues,
  { userId, membership }: HouseholdContext,
): boolean {
  const stored = { accountId, name, icon, targetCents, dueDate, repeatRule };
  const sent = seesAccounts(membership) ? values : { ...values, accountId };
  return createdBy === userId && isDeepStrictEqual(stored, sent);
}

/** Whether an edit changes when the goal is due. Sending the stored values again changes nothing. */
const isRescheduled = (goal: Goal, { dueDate, repeatRule }: GoalValues): boolean =>
  dueDate !== goal.dueDate || !isDeepStrictEqual(repeatRule, goal.repeatRule);

/** The user has chosen the due date or the rhythm: the next dates are counted from this due date. */
const chosenNow = (
  { cycleNo }: Goal,
  { dueDate }: GoalValues,
): Pick<Goal, 'dueAnchor' | 'dueChosenCycleNo'> => ({
  dueAnchor: dueDate,
  dueChosenCycleNo: cycleNo,
});

/**
 * Refuses an account that the user cannot choose: it does not exist, is in another household, or the
 * user may not read the accounts. The answer is the same, so it says nothing about the account. Call
 * it under the household lock, which deleting an account takes as well.
 */
async function assertAccount(
  { householdId, membership }: HouseholdContext,
  accountId: string,
  manager: EntityManager,
): Promise<void> {
  const known =
    seesAccounts(membership) && (await manager.existsBy(Account, { householdId, id: accountId }));
  if (!known) throw fieldError('accountId', ACCOUNT_UNKNOWN);
}

/**
 * The savings goals of a household (S02, S03, B01, B02). The guards have resolved the membership;
 * every write checks it again under the lock of the household row (ADR 0011). Changes are not in the
 * audit log, which is for security events.
 */
@Injectable()
export class GoalsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: HouseholdAccess,
    private readonly records: RecordAccess,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * All goals, or those that use one account: by due date, those without a date last, then by name.
   */
  async list(
    { householdId, membership }: HouseholdContext,
    accountId?: string,
  ): Promise<GoalDto[]> {
    const goals = await readSavedGoals(
      this.dataSource.manager,
      householdId,
      accountId === undefined ? {} : { accountId },
    );
    return goals.map((goal) => goalDto(goal, membership));
  }

  /**
   * Creates a goal (B01). A repeated request finds its goal and creates nothing (`created: false`);
   * any other use of a known id is refused (ADR 0017).
   */
  async create(
    { householdId, userId }: HouseholdContext,
    request: GoalCreateRequest,
  ): Promise<{ goal: GoalDto; created: boolean }> {
    assertClientId(request.id, this.clock.now());
    const values: GoalValues = {
      accountId: request.accountId.toLowerCase(),
      name: request.name,
      icon: request.icon,
      targetCents: request.targetCents,
      dueDate: request.dueDate ?? null,
      repeatRule: plainRepeatRule(request.repeatRule ?? { type: 'none' }),
    };
    try {
      return await this.dataSource.transaction(async (manager) => {
        const household = await this.access.require(userId, householdId, 'goals.write', manager, {
          lock: true,
        });
        const stored = await manager.findOneBy(Goal, { householdId, id: request.id });
        if (stored !== null) {
          if (!isRepeated(stored, values, household)) throw idConflict();
          const saved = await readSavedGoal(manager, householdId, stored.id);
          return { goal: goalDto(saved, household.membership), created: false };
        }
        await assertAccount(household, values.accountId, manager);
        if ((await manager.countBy(Goal, { householdId })) >= GOALS_PER_HOUSEHOLD) {
          throw new ApiException(409, ErrorCode.GOAL_LIMIT_REACHED, { limit: GOALS_PER_HOUSEHOLD });
        }
        const goal: Goal = {
          ...values,
          id: request.id.toLowerCase(),
          householdId,
          dueAnchor: values.dueDate,
          cycleNo: 1,
          dueChosenCycleNo: 1,
          createdBy: userId,
          createdAt: this.clock.now(),
        };
        await manager.insert(Goal, goal);
        return {
          goal: goalDto({ goal, savedCents: 0, rates: NO_RATES }, household.membership),
          created: true,
        };
      });
    } catch (error) {
      throw goalWriteError(error);
    }
  }

  /** One goal; 404 if it was deleted since the guard found it. */
  async read({ householdId, recordId, membership }: RecordContext): Promise<GoalDto> {
    const [goal] = await readSavedGoals(this.dataSource.manager, householdId, { ids: [recordId] });
    if (goal === undefined) throw householdNotFound();
    return goalDto(goal, membership);
  }

  /**
   * Edits a goal (B02). Somebody who may not read the accounts can change everything but the account,
   * and is told nothing about it, also not whether the one they sent is right.
   */
  async update(record: RecordContext, request: GoalUpdateRequest): Promise<GoalDto> {
    const key = { householdId: record.householdId, id: record.recordId };
    try {
      return await this.dataSource.transaction(async (manager) => {
        const household = await this.records.requireLocked(record, 'goals.write', manager);
        const goal = await manager.findOneByOrFail(Goal, key);
        const accountId = request.accountId?.toLowerCase();
        if (accountId !== undefined) await assertAccount(household, accountId, manager);
        const values: GoalValues = {
          accountId: accountId ?? goal.accountId,
          name: request.name ?? goal.name,
          icon: request.icon ?? goal.icon,
          targetCents: request.targetCents ?? goal.targetCents,
          // Null removes the date.
          dueDate: request.dueDate === undefined ? goal.dueDate : request.dueDate,
          repeatRule: plainRepeatRule(request.repeatRule ?? goal.repeatRule),
        };
        const changes = {
          ...values,
          ...(isRescheduled(goal, values) ? chosenNow(goal, values) : {}),
        };
        await manager.update(Goal, key, changes);
        const saved = await readSavedGoal(manager, record.householdId, goal.id);
        return goalDto(saved, household.membership);
      });
    } catch (error) {
      throw goalWriteError(error);
    }
  }

  /** Deletes the goal for good (S03); it has no trash. */
  async delete(record: RecordContext): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.records.requireLocked(record, 'goals.write', manager);
      await this.notifications.forget(manager, record.householdId, { goalId: record.recordId });
      await manager.delete(Goal, { householdId: record.householdId, id: record.recordId });
    });
  }
}
