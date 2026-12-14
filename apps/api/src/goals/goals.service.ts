import { type HouseholdMembership, canPerform } from '@fintrack/shared';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { type HouseholdContext, householdNotFound } from '../households/access/household-access.js';
import type { RecordContext } from '../households/access/record-access.js';
import type { GoalDto } from './dto/goal.dto.js';
import { Goal } from './goal.entity.js';

/**
 * The response for one member. Which account holds the money is part of the balances: whoever may
 * not read the accounts does not learn it from a goal (ADR 0011).
 */
const goalDto = (goal: Goal, membership: HouseholdMembership): GoalDto => ({
  id: goal.id,
  householdId: goal.householdId,
  accountId: canPerform(membership, 'accounts.read') ? goal.accountId : null,
  name: goal.name,
  icon: goal.icon,
  targetCents: goal.targetCents,
  dueDate: goal.dueDate,
  repeatRule: goal.repeatRule,
  createdAt: goal.createdAt.toISOString(),
});

/** The savings goals of a household (S02, S03, B01, B02). The guards have resolved the membership. */
@Injectable()
export class GoalsService {
  constructor(private readonly dataSource: DataSource) {}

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

  /** One goal; 404 if it was deleted since the guard found it. */
  async read({ householdId, recordId, membership }: RecordContext): Promise<GoalDto> {
    const goal = await this.dataSource.manager.findOneBy(Goal, { householdId, id: recordId });
    if (goal === null) throw householdNotFound();
    return goalDto(goal, membership);
  }
}
