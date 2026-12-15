/** How far a savings goal is; see {@link goalProgress}. */
export interface GoalProgress {
  /** At least the target is saved. */
  reached: boolean;
  /** Whole percent from 0 to 100, rounded down: 100 only if the goal is reached. */
  percent: number;
  /** What is missing until the target, never below 0. */
  missingCents: number;
}

/**
 * The progress of a savings goal in its current cycle. The API sends the two amounts only, so that
 * everyone who shows a goal derives the rest the same way.
 */
export function goalProgress(goal: { savedCents: number; targetCents: number }): GoalProgress {
  const { savedCents, targetCents } = goal;
  const reached = savedCents >= targetCents;
  return {
    reached,
    // Whole cents: saved × 100 stays a safe integer up to the largest amount.
    percent: reached ? 100 : Math.max(0, Math.floor((savedCents * 100) / targetCents)),
    missingCents: Math.max(0, targetCents - savedCents),
  };
}
