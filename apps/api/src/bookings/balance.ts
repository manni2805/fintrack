import { type BookingType, MAX_SAVED_CENTS } from '@fintrack/shared';

/** What of a booking counts for the saved amount of its goal. */
export interface Entry {
  type: BookingType;
  amountCents: number;
}

/** A deposit adds its amount, a withdrawal takes it away. */
export const signedCents = ({ type, amountCents }: Entry): number =>
  type === 'in' ? amountCents : -amountCents;

/** Why a write cannot leave a goal with the amount it would have. */
export type BalanceProblem =
  /** A withdrawal of more than `maxCents`, what is saved without it. */
  | { code: 'WITHDRAWAL_EXCEEDS_SAVED'; maxCents: number }
  /** A deposit that was withdrawn again: at least `minCents` of it has to stay. */
  | { code: 'DEPOSIT_ALREADY_WITHDRAWN'; minCents: number }
  /** More than `MAX_SAVED_CENTS`. */
  | { code: 'SAVED_TOO_HIGH' };

/**
 * The saved amount of one goal after a write takes `removed` out of its current cycle and puts
 * `added` in (either may be null), or the problem if it would be below 0 or above
 * `MAX_SAVED_CENTS`. Only the total counts, not the order of the booking dates (data model).
 */
export function rebalance(
  savedCents: number,
  removed: Entry | null,
  added: Entry | null,
): { savedCents: number } | { problem: BalanceProblem } {
  const rest = savedCents - (removed === null ? 0 : signedCents(removed));
  const result = rest + (added === null ? 0 : signedCents(added));
  if (result > MAX_SAVED_CENTS) return { problem: { code: 'SAVED_TOO_HIGH' } };
  if (result >= 0) return { savedCents: result };
  // Below 0 without the old version: some of that deposit was withdrawn already.
  if (rest < 0) return { problem: { code: 'DEPOSIT_ALREADY_WITHDRAWN', minCents: -rest } };
  return { problem: { code: 'WITHDRAWAL_EXCEEDS_SAVED', maxCents: rest } };
}
