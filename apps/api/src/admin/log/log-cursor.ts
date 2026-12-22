import { ValidateBy } from 'class-validator';

/** The last entry of a page. `at` is its time in UTC with the microseconds of the database. */
export interface LogPosition {
  at: string;
  id: string;
}

const POSITION =
  /^([1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3})\d{3}Z_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** A time that exists, unlike 30 February or 24:00, which `Date` moves on. */
function isTime(milliseconds: string): boolean {
  const time = new Date(`${milliseconds}Z`);
  return !Number.isNaN(time.getTime()) && time.toISOString() === `${milliseconds}Z`;
}

export const encodeLogCursor = ({ at, id }: LogPosition): string =>
  Buffer.from(`${at}_${id}`, 'latin1').toString('base64url');

/** `null` for everything that {@link encodeLogCursor} does not write. */
export function decodeLogCursor(cursor: string): LogPosition | null {
  const text = Buffer.from(cursor, 'base64url').toString('latin1');
  const milliseconds = POSITION.exec(text)?.[1];
  if (milliseconds === undefined || !isTime(milliseconds)) return null;
  const [at, id] = text.split('_') as [string, string];
  return encodeLogCursor({ at, id }) === cursor ? { at, id } : null;
}

/** The `nextCursor` of an earlier answer. The field error is `MATCHES`. */
export const IsLogCursor = () =>
  ValidateBy({
    name: 'matches',
    validator: {
      validate: (value: unknown) => typeof value === 'string' && decodeLogCursor(value) !== null,
      defaultMessage: () => '$property must be the nextCursor of an earlier answer',
    },
  });
