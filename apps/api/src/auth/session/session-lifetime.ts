/** Lifetimes of ADR 0012. */
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** A signed-in session ends after 14 days without a request … */
export const IDLE_LIFETIME_MS = 14 * DAY;
/** … and 30 days after sign-in at the latest. */
export const ABSOLUTE_LIFETIME_MS = 30 * DAY;
/** An anonymous pre-session (CSRF token for the sign-in and setup forms) lives 2 hours. */
export const PRE_SESSION_LIFETIME_MS = 2 * HOUR;
/** `last_seen_at` is written at most once a minute, not on every request. */
export const TOUCH_INTERVAL_MS = MINUTE;

export interface SessionTimes {
  createdAt: Date;
  lastSeenAt: Date;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
}

const plus = (date: Date, ms: number) => new Date(date.getTime() + ms);
const earlier = (a: Date, b: Date) => (a.getTime() <= b.getTime() ? a : b);

/** Times of a new session; a pre-session has one deadline that never moves. */
export function newSessionTimes(now: Date, signedIn: boolean): SessionTimes {
  const absoluteExpiresAt = plus(now, signedIn ? ABSOLUTE_LIFETIME_MS : PRE_SESSION_LIFETIME_MS);
  return {
    createdAt: now,
    lastSeenAt: now,
    idleExpiresAt: signedIn
      ? earlier(plus(now, IDLE_LIFETIME_MS), absoluteExpiresAt)
      : absoluteExpiresAt,
    absoluteExpiresAt,
  };
}

export function isExpired(
  times: Pick<SessionTimes, 'idleExpiresAt' | 'absoluteExpiresAt'>,
  now: Date,
): boolean {
  const deadline = earlier(times.idleExpiresAt, times.absoluteExpiresAt);
  return now.getTime() >= deadline.getTime();
}

/**
 * New `last_seen_at` and idle deadline after a request, or `null` while the last write is less
 * than a minute old. The idle deadline never passes the absolute one; a pre-session keeps its own.
 */
export function touchedTimes(
  times: SessionTimes,
  now: Date,
  signedIn: boolean,
): Pick<SessionTimes, 'lastSeenAt' | 'idleExpiresAt'> | null {
  if (now.getTime() - times.lastSeenAt.getTime() < TOUCH_INTERVAL_MS) return null;
  return {
    lastSeenAt: now,
    idleExpiresAt: signedIn
      ? earlier(plus(now, IDLE_LIFETIME_MS), times.absoluteExpiresAt)
      : times.absoluteExpiresAt,
  };
}
