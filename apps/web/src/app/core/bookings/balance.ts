import type { BookingInfo } from '@fintrack/shared';

/** What counts of a booking for the saved amount of its goal. */
export type Entry = Pick<BookingInfo, 'type' | 'amountCents'>;

/** What a booking adds to the saved amount: a deposit counts, a withdrawal takes away. */
export const signedCents = ({ type, amountCents }: Entry): number =>
  type === 'in' ? amountCents : -amountCents;
