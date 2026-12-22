import { knownTimeZone, todayIn } from '@fintrack/shared';
import type { EntityManager } from 'typeorm';

/**
 * The time zone to compute with for the household (ADR 0031). Read it inside the transaction that
 * uses it, after the lock of the household for a write: an admin may be changing it.
 */
export async function householdTimeZone(
  manager: EntityManager,
  householdId: string,
): Promise<string> {
  const [row] = (await manager.query('SELECT time_zone FROM household WHERE id = $1', [
    householdId,
  ])) as { time_zone: string }[];
  return knownTimeZone(row?.time_zone);
}

/** Today in the household at `now`; read it as `householdTimeZone()`. */
export async function householdToday(
  manager: EntityManager,
  householdId: string,
  now: Date,
): Promise<string> {
  return todayIn(await householdTimeZone(manager, householdId), now);
}

/** Every time zone that a household has, as stored; few, however many households there are. */
export async function readTimeZones(manager: EntityManager): Promise<string[]> {
  const rows = (await manager.query(
    'SELECT DISTINCT time_zone FROM household ORDER BY time_zone',
  )) as { time_zone: string }[];
  return rows.map((row) => row.time_zone);
}

/**
 * A table `day (time_zone, today)` for the `FROM` of a query over the households of several time
 * zones, from the parameter `$1` that `daysParameter()` makes.
 */
export const DAY_TABLE = `(SELECT key AS time_zone, value::date AS today
                             FROM jsonb_each_text($1::jsonb)) AS day`;

export const daysParameter = (timeZones: readonly string[], now: Date): string =>
  JSON.stringify(Object.fromEntries(timeZones.map((name) => [name, todayIn(name, now)])));
