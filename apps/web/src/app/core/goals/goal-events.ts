import { type GoalEvent, type GoalInfo, goalProgress } from '@fintrack/shared';

/**
 * Whether a write alone reached a goal, for a repeated request, whose answer has no events (ADR
 * 0017): `savedCents` is what the goal `was` would hold after it. If others changed the goal
 * meanwhile, that is not certain, so nothing.
 */
export function reachedAlone(was: GoalInfo, now: GoalInfo, savedCents: number): GoalEvent[] {
  const alone =
    now.cycleNo === was.cycleNo &&
    now.targetCents === was.targetCents &&
    now.savedCents === savedCents;
  return alone && !goalProgress(was).reached && goalProgress(now).reached
    ? [{ type: 'goalReached', goalId: now.id, cycleNo: now.cycleNo }]
    : [];
}
