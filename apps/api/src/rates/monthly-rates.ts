import type { RateRhythm, RepeatUnit } from '@fintrack/shared';
import type { EntityManager } from 'typeorm';
import { centsTransformer } from '../database/cents.transformer.js';

/** How often a year each rhythm books; `custom` is the frequency of its unit divided by `every`. */
const PER_YEAR: Record<Exclude<RateRhythm['type'], 'custom'>, number> = {
  weekly: 52,
  monthly: 12,
  quarterly: 4,
  halfyearly: 2,
  yearly: 1,
};
const UNITS_PER_YEAR: Record<RepeatUnit, number> = { day: 365, week: 52, month: 12, year: 1 };

/** What active savings rates put aside in an average month. */
export interface MonthlyRates {
  totalCents: number;
  /** By goal, only goals with an active rate. */
  byGoal: Map<string, number>;
}

/**
 * Brings the active rates of a household to a month: a year has 52 weeks or 365 days, a month is a
 * twelfth of it. Each goal and the total are rounded once from the exact sum, so the total can differ
 * by some cents from the sum of the goals. The 20 decimals and the first `round` keep a third plus a
 * sixth of a cent the half that it is.
 */
export async function readMonthlyRates(
  manager: EntityManager,
  householdId: string,
): Promise<MonthlyRates> {
  const rows = (await manager.query(
    `SELECT goal_id, round(round(coalesce(sum(cents_a_month), 0), 6))::text AS total
       FROM (SELECT goal_id,
                    amount_cents::numeric(40, 20)
                      * CASE WHEN rhythm->>'type' = 'custom'
                             THEN ($3::jsonb->>(rhythm->>'unit'))::int
                             ELSE ($2::jsonb->>(rhythm->>'type'))::int END
                      / (12 * coalesce((rhythm->>'every')::int, 1)) AS cents_a_month
               FROM rate
              WHERE household_id = $1 AND status = 'active') AS active_rate
      GROUP BY ROLLUP (goal_id)`,
    [householdId, JSON.stringify(PER_YEAR), JSON.stringify(UNITS_PER_YEAR)],
  )) as { goal_id: string | null; total: string }[];
  const cents = new Map(rows.map((row) => [row.goal_id, centsTransformer.from(row.total) ?? 0]));
  // The row of ROLLUP without a goal is the total.
  const totalCents = cents.get(null) ?? 0;
  const byGoal = new Map([...cents].filter((row): row is [string, number] => row[0] !== null));
  return { totalCents, byGoal };
}
