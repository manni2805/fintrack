import type { RateLimitCheck } from '../rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../rate-limit/rate-limits.js';

/** The limit on codes of one account, from every address, sign-in and endpoint together. */
export const mfaAccountCheck = (userId: string): RateLimitCheck => ({
  limit: RATE_LIMITS.mfaVerifyAccount,
  subject: userId,
});
