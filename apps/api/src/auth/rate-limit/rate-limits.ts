import { createHash } from 'node:crypto';

/** A fixed-window limit: at most `limit` hits per `windowMs`, counted per subject. */
export interface RateLimit {
  /** Stable name; part of the counter key and of the audit event. */
  readonly name: string;
  readonly limit: number;
  readonly windowMs: number;
}

const MINUTE = 60 * 1000;

/**
 * The limits of the authentication slice (ADR 0012, ADR 0020), on top of the global limit of 300
 * requests per minute per address. Counters live in `rate_limit_counter`.
 *
 * Sign-in per account is a progressive delay instead of a lock: every attempt counts in all three
 * tiers, a successful sign-in clears them, and a blocked client waits at most until the end of the
 * longest exceeded window (1 minute, then 15 minutes, then 1 hour) – nothing an admin has to undo.
 * The account is the normalised e-mail address as typed, whether an account exists or not, so the
 * answer does not reveal it.
 */
export const RATE_LIMITS = {
  /** `GET /api/auth/csrf` when it creates a pre-session (reading the token of a session is free). */
  preSessionIp: { name: 'preSession.ip', limit: 30, windowMs: 15 * MINUTE },
  /** `POST /api/auth/login` per client address, whatever the account. */
  signInIp: { name: 'signIn.ip', limit: 20, windowMs: 15 * MINUTE },
  /** `POST /api/auth/login` per account, in growing tiers. */
  signInAccount: [
    { name: 'signIn.account.1m', limit: 5, windowMs: MINUTE },
    { name: 'signIn.account.15m', limit: 10, windowMs: 15 * MINUTE },
    { name: 'signIn.account.1h', limit: 20, windowMs: 60 * MINUTE },
  ],
  /** `POST /api/setup` per client address. */
  setupIp: { name: 'setup.ip', limit: 10, windowMs: 15 * MINUTE },
} as const satisfies Record<string, RateLimit | readonly RateLimit[]>;

/** Windows older than this are over for every limit and are deleted by the clean-up. */
export const LONGEST_WINDOW_MS = Math.max(
  ...Object.values(RATE_LIMITS)
    .flat()
    .map((limit: RateLimit) => limit.windowMs),
);

/** Start of the fixed window that contains `now`: a multiple of the window length since the epoch. */
export function windowStart(now: Date, windowMs: number): Date {
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
}

/** Seconds until the window ends, rounded up, at least 1 (the `Retry-After` value). */
export function retryAfterSeconds(now: Date, start: Date, windowMs: number): number {
  return Math.max(1, Math.ceil((start.getTime() + windowMs - now.getTime()) / 1000));
}

/**
 * The counter key: SHA-256 of limiter name and subject (client address or normalised e-mail
 * address), so the table holds neither (data model: rate_limit_counter).
 */
export function counterKey(name: string, subject: string): Buffer {
  return createHash('sha256').update(`${name}\u0000${subject}`).digest();
}
