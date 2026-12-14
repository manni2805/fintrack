import { ErrorCode } from '@fintrack/shared';
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../../audit/audit.service.js';
import { CLOCK, type Clock } from '../../common/clock.js';
import { ApiException } from '../../http/api-exception.js';
import {
  LONGEST_WINDOW_MS,
  type RateLimit,
  addressSubject,
  counterKey,
  retryAfterSeconds,
  windowStart,
} from './rate-limits.js';

/** One limit applied to one subject (a client address or a normalised e-mail address). */
export interface RateLimitCheck {
  limit: RateLimit;
  subject: string;
}

/** One attempt that was counted, so that it can be given back. */
export interface CountedAttempt {
  key: Buffer;
  windowStart: Date;
}

/** A limit per client address (an IPv6 address counts as its /64). */
export const perAddress = (limit: RateLimit, ip: string): RateLimitCheck => ({
  limit,
  subject: addressSubject(ip),
});

/** 429 RATE_LIMITED with `Retry-After`, the same body as the global limit (ADR 0020). */
export const rateLimited = (retryAfter: number) =>
  new ApiException(429, ErrorCode.RATE_LIMITED, {}, undefined, {
    'Retry-After': String(retryAfter),
  });

/**
 * Fixed-window counters in PostgreSQL (`rate_limit_counter`, ADR 0012): they survive a restart and
 * need no further service. One upsert per limit and request.
 */
@Injectable()
export class RateLimiter {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly audit: AuditService,
  ) {}

  /**
   * Counts one hit for every check and answers 429 if any of them is over its limit, with the
   * `Retry-After` of the longest wait. The first hit over a limit in a window is audited once.
   * `ip` is the client address, recorded in that audit event. Returns what was counted, for
   * `giveBack`.
   */
  async consume(checks: readonly RateLimitCheck[], ip: string): Promise<CountedAttempt[]> {
    const now = this.clock.now();
    const counted: CountedAttempt[] = [];
    let retryAfter = 0;
    for (const { limit, subject } of checks) {
      const start = windowStart(now, limit.windowMs);
      const key = counterKey(limit.name, subject);
      counted.push({ key, windowStart: start });
      const [row] = (await this.dataSource.query(
        `INSERT INTO rate_limit_counter (key_hash, window_start, hits) VALUES ($1, $2, 1)
         ON CONFLICT (key_hash, window_start) DO UPDATE SET hits = rate_limit_counter.hits + 1
         RETURNING hits`,
        [key, start],
      )) as { hits: number }[];
      const hits = row?.hits ?? 1;
      if (hits <= limit.limit) continue;
      if (hits === limit.limit + 1) {
        await this.audit.record({
          action: 'rateLimit.exceeded',
          meta: { limiter: limit.name, ip },
        });
      }
      retryAfter = Math.max(retryAfter, retryAfterSeconds(now, start, limit.windowMs));
    }
    if (retryAfter > 0) throw rateLimited(retryAfter);
    return counted;
  }

  /**
   * Gives back exactly these attempts, for limits that only failures shall use up. Every attempt is
   * still counted before it is checked, so simultaneous ones cannot exceed the limit; this undoes
   * the successful one, in the window it was counted in, and leaves all others.
   */
  async giveBack(counted: readonly CountedAttempt[], manager?: EntityManager): Promise<void> {
    for (const { key, windowStart: start } of counted) {
      await (manager ?? this.dataSource.manager).query(
        `UPDATE rate_limit_counter SET hits = hits - 1
          WHERE key_hash = $1 AND window_start = $2 AND hits > 0`,
        [key, start],
      );
    }
  }

  /** Clears the counters of these checks in every window (after a successful sign-in). */
  async reset(checks: readonly RateLimitCheck[], manager?: EntityManager): Promise<void> {
    const keys = checks.map(({ limit, subject }) => counterKey(limit.name, subject));
    await (manager ?? this.dataSource.manager).query(
      'DELETE FROM rate_limit_counter WHERE key_hash = ANY($1)',
      [keys],
    );
  }

  /** Deletes windows that are over for every limit; returns how many rows went. */
  async deleteExpired(): Promise<number> {
    const before = new Date(this.clock.now().getTime() - LONGEST_WINDOW_MS);
    const [, count] = (await this.dataSource.query(
      'DELETE FROM rate_limit_counter WHERE window_start <= $1',
      [before],
    )) as [unknown, number];
    return count;
  }
}
