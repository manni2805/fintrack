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
/** A sign-in that still needs its second factor ends 10 minutes after the password (ADR 0024). */
export const PENDING_LIFETIME_MS = 10 * MINUTE;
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

/** What a session is: signed in, an anonymous pre-session, or a pending sign-in. */
export type SessionKind = 'signedIn' | 'anonymous' | 'pending';

const LIFETIME_MS: Readonly<Record<SessionKind, number>> = {
  signedIn: ABSOLUTE_LIFETIME_MS,
  anonymous: PRE_SESSION_LIFETIME_MS,
  pending: PENDING_LIFETIME_MS,
};

/** Times of a new session; only a signed-in one has an idle deadline that moves. */
export function newSessionTimes(now: Date, kind: SessionKind): SessionTimes {
  const absoluteExpiresAt = plus(now, LIFETIME_MS[kind]);
  return {
    createdAt: now,
    lastSeenAt: now,
    idleExpiresAt:
      kind === 'signedIn'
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
