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
