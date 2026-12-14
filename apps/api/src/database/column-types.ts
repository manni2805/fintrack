import { TypeOverrides } from 'pg';

/** The object id of the type `date` in PostgreSQL. */
const DATE_OID = 1082;

/**
 * How the driver reads columns. A `date` stays the text of the database, `YYYY-MM-DD`: the default is
 * midnight in the time zone of the process as a JavaScript `Date`, which can be another day.
 */
export function columnTypes(): TypeOverrides {
  const types = new TypeOverrides();
  types.setTypeParser(DATE_OID, (text) => text);
  return types;
}
