import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { type CountedAttempt, RateLimiter } from '../rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../rate-limit/rate-limits.js';

/** A code that was counted and may be checked now. */
export interface CountedCode {
  userId: string;
  day: CountedAttempt[];
}

/**
 * The limits on codes of one account, from every address, sign-in and change together (ADR 0024):
 * 5 in 15 minutes and 30 a day. A code is counted before it is checked, so simultaneous requests
 * cannot exceed a limit.
 */
@Injectable()
export class MfaCodeLimiter {
  constructor(private readonly limiter: RateLimiter) {}

  /** Counts one code; 429 if the account has used up a limit. */
  async count(userId: string, ip: string): Promise<CountedCode> {
    await this.limiter.consume([{ limit: RATE_LIMITS.mfaVerifyAccount, subject: userId }], ip);
    // Only now: a code that the first limit refuses is not checked and must not use up the day.
    const day = await this.limiter.consume(
      [{ limit: RATE_LIMITS.mfaVerifyAccountDay, subject: userId }],
      ip,
    );
    return { userId, day };
  }

  /**
   * The code was right, in the transaction that uses it up. Clears the 15 minutes, but of the day it
   * gives back only this one code: otherwise every sign-in of the owner would give someone who
   * knows the password 30 new tries.
   */
  async accept({ userId, day }: CountedCode, manager: EntityManager): Promise<void> {
    await this.limiter.reset([{ limit: RATE_LIMITS.mfaVerifyAccount, subject: userId }], manager);
    await this.limiter.giveBack(day, manager);
  }
}
