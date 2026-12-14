import type { Response } from 'supertest';
import { Goal } from '../../src/goals/goal.entity.js';
import { AccountsTestApp } from './account-support.js';

/** The API and the people of the account tests, with helpers for the savings goals (S02, S03). */
export class GoalsTestApp extends AccountsTestApp {
  /** The stored goals of a household, oldest first. */
  storedGoals(householdId: string): Promise<Goal[]> {
    return this.dataSource
      .getRepository(Goal)
      .find({ where: { householdId }, order: { createdAt: 'ASC', id: 'ASC' } });
  }
}

/** The field errors of a response as `{ field: code }`. */
export const fieldCodes = (response: Response): Record<string, string> =>
  Object.fromEntries(
    Object.entries((response.body as { errors: Record<string, { code: string }> }).errors).map(
      ([field, { code }]) => [field, code],
    ),
  );
