import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { type CountedAttempt, RateLimiter } from '../rate-limit/rate-limiter.js';
import { RATE_LIMITS, addressSubject } from '../rate-limit/rate-limits.js';
import { recoveryCodeHash } from './recovery-codes.js';

/** A code that was counted and may be checked now. */
export interface CountedCode {
  userId: string;
  /** Empty for a recovery code. */
  day: CountedAttempt[];
}

/**
 * The limits on codes of one account, from every address, sign-in and change together (ADR 0024):
 * 5 in 15 minutes and 30 a day. A code is counted before it is checked, so simultaneous requests
 * cannot exceed a limit.
 *
 * Texts in the form of a recovery code are exempt: 80 random bits cannot be guessed, and someone who
 * knows the password could otherwise use up the limits and lock the owner out. Everything else
 * counts, also what is no code at all. A text of this form is never checked as a code of the
 * authenticator (six digits), so it is no way around the limits.
 */
@Injectable()
export class MfaCodeLimiter {
  constructor(private readonly limiter: RateLimiter) {}

  /**
   * Counts one code; 429 if a limit is used up. A recovery code at the sign-in is already limited by
   * the client address and the attempts of the pending sign-in, for a change it is limited here.
   */
  async count(
    userId: string,
    code: string,
    ip: string,
    usedFor: 'signIn' | 'change',
  ): Promise<CountedCode> {
    if (recoveryCodeHash(code) !== null) {
      if (usedFor === 'change') {
        const subject = `${userId}\u0000${addressSubject(ip)}`;
        await this.limiter.consume([{ limit: RATE_LIMITS.mfaRecoveryAccountIp, subject }], ip);
      }
      return { userId, day: [] };
    }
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
