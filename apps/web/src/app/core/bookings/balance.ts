import {
  type BookingInfo,
  ErrorCode,
  MAX_SAVED_CENTS,
  WITHDRAWAL_EXCEEDS_SAVED,
} from '@fintrack/shared';

/** What counts of a booking for the saved amount of its goal. */
export type Entry = Pick<BookingInfo, 'type' | 'amountCents'>;

/** What a goal would have saved, with the field error of the API if it cannot. */
export interface Balance {
  savedCents: number;
  problem?: { code: string; params: Record<string, unknown> };
}

/** What a booking adds to the saved amount: a deposit counts, a withdrawal takes away. */
export const signedCents = ({ type, amountCents }: Entry): number =>
  type === 'in' ? amountCents : -amountCents;

/**
 * The saved amount of a goal once `removed` has left its current cycle and `added` has joined it;
 * either may be `null`. The same rules as in the API, which stays the authority: an edited booking
 * is measured against what is saved without it, never below 0 and never above `MAX_SAVED_CENTS`.
 */
export function rebalance(savedCents: number, removed: Entry | null, added: Entry | null): Balance {
  const rest = savedCents - (removed ? signedCents(removed) : 0);
  const after = rest + (added ? signedCents(added) : 0);
  if (after > MAX_SAVED_CENTS) {
    return { savedCents: after, problem: { code: ErrorCode.SAVED_TOO_HIGH, params: {} } };
  }
  if (after >= 0) return { savedCents: after };
  // Below 0 even without it: some of that deposit was withdrawn already.
  const problem: Balance['problem'] =
    rest < 0
      ? { code: ErrorCode.DEPOSIT_ALREADY_WITHDRAWN, params: { minCents: -rest } }
      : { code: WITHDRAWAL_EXCEEDS_SAVED, params: { maxCents: rest } };
  return { savedCents: after, problem };
}
