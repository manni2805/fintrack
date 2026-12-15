import type { EntityManager } from 'typeorm';
import { Booking } from '../bookings/booking.entity.js';
import { centsTransformer } from '../database/cents.transformer.js';
import { Goal } from './goal.entity.js';

/** A goal with the saved amount of its current cycle. */
export interface SavedGoal {
  goal: Goal;
  savedCents: number;
}

/** Which goals of the household to read: all, those of one account, or some by id. */
export type GoalSelection =
  { accountId: string } | { ids: readonly string[] } | Record<string, never>;

/**
 * Reads goals of one household together with their saved amount in one statement, so the amount
 * belongs to the cycle the goal is in (data model: derived values). The amount is the sum of the
 * deposits minus the withdrawals of the current cycle that are not deleted; it is never stored.
 * The order is the one of the list of goals: by due date, those without a date last, then by name.
 */
export async function readSavedGoals(
  manager: EntityManager,
  householdId: string,
  selection: GoalSelection = {},
): Promise<SavedGoal[]> {
  const query = manager
    .getRepository(Goal)
    .createQueryBuilder('goal')
    .addSelect(
      (sum) =>
        sum
          .select(
            `coalesce(sum(CASE WHEN booking.type = 'in' THEN booking.amount_cents
                               ELSE -booking.amount_cents END), 0)`,
          )
          .from(Booking, 'booking')
          .where('booking.household_id = goal.household_id')
          .andWhere('booking.goal_id = goal.id')
          .andWhere('booking.cycle_no = goal.cycle_no')
          .andWhere('booking.deleted_at IS NULL'),
      'saved_cents',
    )
    .where('goal.householdId = :householdId', { householdId });
  if ('accountId' in selection) {
    query.andWhere('goal.accountId = :accountId', { accountId: selection.accountId });
  }
  if ('ids' in selection) {
    // The null keeps the list from being empty, which would not be SQL.
    query.andWhere('goal.id IN (:...ids)', { ids: [...selection.ids, null] });
  }
  const { entities, raw } = await query
    .orderBy('goal.dueDate', 'ASC', 'NULLS LAST')
    .addOrderBy('lower(goal.name)')
    .addOrderBy('goal.id')
    .getRawAndEntities<{ goal_id: string; saved_cents: string }>();
  const saved = new Map(raw.map((row) => [row.goal_id, centsTransformer.from(row.saved_cents)]));
  return entities.map((goal) => ({ goal, savedCents: saved.get(goal.id) ?? 0 }));
}

/** One goal that the caller knows to exist, e.g. under the lock of its household. */
export async function readSavedGoal(
  manager: EntityManager,
  householdId: string,
  id: string,
): Promise<SavedGoal> {
  const [goal] = await readSavedGoals(manager, householdId, { ids: [id] });
  if (goal === undefined) throw new Error('The goal does not exist');
  return goal;
}
