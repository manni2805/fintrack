/**
 * How often something repeats: a savings goal after its payout (`goal.repeat_rule`) and later a
 * savings rate (`rate.rhythm`). The values are stored, so never rename or remove one.
 */
export const REPEAT_TYPES = [
  'none',
  'weekly',
  'monthly',
  'quarterly',
  'halfyearly',
  'yearly',
  'custom',
] as const;
export type RepeatType = (typeof REPEAT_TYPES)[number];

/** The units of “Custom”: every `every` days, weeks, months or years. */
export const REPEAT_UNITS = ['day', 'week', 'month', 'year'] as const;
export type RepeatUnit = (typeof REPEAT_UNITS)[number];

/** “Custom” repeats every 1 to 999 units. */
export const MAX_REPEAT_EVERY = 999;

/** `every` and `unit` belong to `custom` only; the API refuses them with any other type. */
export type RepeatRule =
  { type: Exclude<RepeatType, 'custom'> } | { type: 'custom'; every: number; unit: RepeatUnit };
