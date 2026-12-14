import {
  ACCOUNT_UNKNOWN,
  GOAL_NAME_TAKEN,
  type GoalCreateRequest,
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
import type { RecordContext } from '../households/access/record-access.js';
import { fieldError } from '../http/api-exception.js';
import type { GoalDto } from './dto/goal.dto.js';
import { plainRepeatRule } from './dto/repeat-rule.dto.js';
import { Goal } from './goal.entity.js';

/** Which account holds the money is part of the balances, not of the goals (ADR 0011). */
const seesAccounts = (membership: HouseholdMembership) => canPerform(membership, 'accounts.read');

/** The response for one member: without the account if they may not read the accounts. */
const goalDto = (goal: Goal, membership: HouseholdMembership): GoalDto => ({
  id: goal.id,
  householdId: goal.householdId,
  accountId: seesAccounts(membership) ? goal.accountId : null,
  name: goal.name,
  icon: goal.icon,
  targetCents: goal.targetCents,
  dueDate: goal.dueDate,
  repeatRule: goal.repeatRule,
  createdAt: goal.createdAt.toISOString(),
});

/** What a write that broke a unique rule means; the index decides about names. */
function goalWriteError(error: unknown): unknown {
  switch (violatedUniqueConstraint(error)) {
    case 'uq_goal_household_id_lower_name':
      return fieldError('name', GOAL_NAME_TAKEN);
    default:
      return error;
  }
}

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
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** All goals by due date, those without a date last, then by name. */
  async list({ householdId, membership }: HouseholdContext): Promise<GoalDto[]> {
    const goals = await this.dataSource
      .getRepository(Goal)
      .createQueryBuilder('goal')
      .where({ householdId })
      .orderBy('goal.dueDate', 'ASC', 'NULLS LAST')
      .addOrderBy('lower(goal.name)')
      .addOrderBy('goal.id')
      .getMany();
    return goals.map((goal) => goalDto(goal, membership));
  }

  /** Creates a goal (B01). */
  async create(
    { householdId, userId }: HouseholdContext,
    request: GoalCreateRequest,
  ): Promise<GoalDto> {
    assertClientId(request.id, this.clock.now());
    const values = {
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
        await assertAccount(household, values.accountId, manager);
        const goal: Goal = {
          ...values,
          id: request.id.toLowerCase(),
          householdId,
          createdBy: userId,
          createdAt: this.clock.now(),
        };
        await manager.insert(Goal, goal);
        return goalDto(goal, household.membership);
      });
    } catch (error) {
      throw goalWriteError(error);
    }
  }

  /** One goal; 404 if it was deleted since the guard found it. */
  async read({ householdId, recordId, membership }: RecordContext): Promise<GoalDto> {
    const goal = await this.dataSource.manager.findOneBy(Goal, { householdId, id: recordId });
    if (goal === null) throw householdNotFound();
    return goalDto(goal, membership);
  }
}
