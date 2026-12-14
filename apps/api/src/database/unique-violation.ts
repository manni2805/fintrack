/**
 * The name of the unique constraint or index a failed write violated, or `undefined` for any other
 * error (SQLSTATE 23505). Services turn it into an answer, e.g. `ACCOUNT_NAME_TAKEN`.
 */
export function violatedUniqueConstraint(error: unknown): string | undefined {
  const { driverError } = error as { driverError?: { code?: unknown; constraint?: unknown } };
  if (driverError?.code !== '23505') return undefined;
  return typeof driverError.constraint === 'string' ? driverError.constraint : undefined;
}
