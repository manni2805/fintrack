import type { RateLimitCheck } from '../rate-limit/rate-limiter.js';
import { RATE_LIMITS, addressSubject } from '../rate-limit/rate-limits.js';

/**
 * The per-account sign-in limits for an e-mail address (lower-case, like the citext column): the
 * tiers per account and client address, and the limit per account from everywhere.
 */
export function signInAccountChecks(email: string, ip: string): RateLimitCheck[] {
  const account = email.toLowerCase();
  const fromAddress = `${account}\u0000${addressSubject(ip)}`;
  return [
    ...RATE_LIMITS.signInAccountIp.map((limit) => ({ limit, subject: fromAddress })),
    { limit: RATE_LIMITS.signInAccount, subject: account },
  ];
}
