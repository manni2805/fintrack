import type { GoalRatesSummary, RateRhythm } from '@fintrack/shared';
import type { EntityManager } from 'typeorm';
import { Booking } from '../bookings/booking.entity.js';
import { centsTransformer } from '../database/cents.transformer.js';
import { Goal } from './goal.entity.js';

/** A goal with the saved amount of its current cycle and the summary of its savings rates. */
export interface SavedGoal {
  goal: Goal;
  savedCents: number;
  rates: GoalRatesSummary;
}

/** The summary of a goal without active rates. */
export const NO_RATES: GoalRatesSummary = { activeCount: 0, single: null };

/** The active rates of the goals, at most 10 each (S02: “€45.00 monthly” or “2 savings rates”). */
async function readRateSummaries(
  manager: EntityManager,
  householdId: string,
  goalIds: readonly string[],
): Promise<Map<string, GoalRatesSummary>> {
  const rows = (await manager.query(
    `SELECT goal_id, amount_cents::text, rhythm FROM rate
      WHERE household_id = $1 AND goal_id = ANY($2::uuid[]) AND status = 'active'`,
    [householdId, goalIds],
  )) as { goal_id: string; amount_cents: string; rhythm: RateRhythm }[];
  const summaries = new Map<string, GoalRatesSummary>();
  for (const row of rows) {
    const { activeCount } = summaries.get(row.goal_id) ?? NO_RATES;
    const single = { amountCents: Number(row.amount_cents), rhythm: row.rhythm };
    summaries.set(row.goal_id, {
      activeCount: activeCount + 1,
      single: activeCount === 0 ? single : null,
    });
  }
  return summaries;
}

/** Which goals of the household to read: all, those of one account, or some by id. */
export type GoalSelection =
  { accountId: string } | { ids: readonly string[] } | Record<string, never>;

/**
 * Reads goals of one household together with their saved amount in one statement, and the summary of
 * their active savings rates in a second one, so the amount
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
  const rates = await readRateSummaries(
    manager,
    householdId,
    entities.map((goal) => goal.id),
  );
  return entities.map((goal) => ({
    goal,
    savedCents: saved.get(goal.id) ?? 0,
    rates: rates.get(goal.id) ?? NO_RATES,
  }));
}

/** How many goals a household has, and whether one of them has something saved. */
export interface GoalFacts {
  goalCount: number;
  hasSavings: boolean;
}

/** The same facts of goals that are read already, as `readSavedGoals()` answers all of a household. */
export const goalFacts = (goals: readonly SavedGoal[]): GoalFacts => ({
  goalCount: goals.length,
  hasSavings: goals.some(({ savedCents }) => savedCents > 0),
});

/** The facts without reading the goals; what is saved is defined as in `readSavedGoals()`. */
export async function readGoalFacts(
  manager: EntityManager,
  householdId: string,
): Promise<GoalFacts> {
  const [facts] = (await manager.query(
    `SELECT count(*)::int AS "goalCount",
            EXISTS (SELECT FROM booking
                      JOIN goal ON goal.household_id = booking.household_id
                               AND goal.id = booking.goal_id
                               AND goal.cycle_no = booking.cycle_no
                     WHERE booking.household_id = $1 AND booking.deleted_at IS NULL
                     GROUP BY goal.id
                    HAVING sum(CASE WHEN booking.type = 'in' THEN booking.amount_cents
                                    ELSE -booking.amount_cents END) > 0) AS "hasSavings"
       FROM goal WHERE household_id = $1`,
    [householdId],
  )) as GoalFacts[];
  return facts ?? { goalCount: 0, hasSavings: false };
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
