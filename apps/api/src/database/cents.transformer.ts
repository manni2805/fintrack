import type { ValueTransformer } from 'typeorm';

/** The amount never goes into the message: errors reach the log (ADR 0019). */
function safe(cents: number): number {
  if (!Number.isSafeInteger(cents)) throw new RangeError('A money column is not a safe integer');
  return cents;
}

/**
 * For every money column (`bigint`, integer cents; data model, Rules): PostgreSQL's driver returns
 * `bigint` as a string, the API works with `number`. Reading and writing throw for anything that a
 * `number` cannot hold exactly.
 */
export const centsTransformer = {
  from: (stored: string | null): number | null =>
    // Number('') is 0, and an empty string is no amount.
    stored === null ? null : safe(stored === '' ? Number.NaN : Number(stored)),
  to: (cents: number | null | undefined): number | null | undefined =>
    cents == null ? cents : safe(cents),
} satisfies ValueTransformer;
