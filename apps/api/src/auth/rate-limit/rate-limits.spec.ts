import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  LONGEST_WINDOW_MS,
  RATE_LIMITS,
  counterKey,
  retryAfterSeconds,
  windowStart,
} from './rate-limits.js';

const MINUTE = 60_000;

describe('rate-limit windows', () => {
  it('starts fixed windows at multiples of their length', () => {
    const now = new Date('2026-12-08T10:07:31.250Z');
    expect(windowStart(now, MINUTE)).toEqual(new Date('2026-12-08T10:07:00.000Z'));
    expect(windowStart(now, 15 * MINUTE)).toEqual(new Date('2026-12-08T10:00:00.000Z'));
    expect(windowStart(new Date('2026-12-08T10:15:00.000Z'), 15 * MINUTE)).toEqual(
      new Date('2026-12-08T10:15:00.000Z'),
    );
  });

  it('asks to retry when the window ends, in whole seconds and at least 1', () => {
    const start = new Date('2026-12-08T10:00:00.000Z');
    expect(retryAfterSeconds(new Date('2026-12-08T10:00:00.000Z'), start, MINUTE)).toBe(60);
    expect(retryAfterSeconds(new Date('2026-12-08T10:00:59.001Z'), start, MINUTE)).toBe(1);
    expect(retryAfterSeconds(new Date('2026-12-08T10:00:59.999Z'), start, MINUTE)).toBe(1);
    expect(retryAfterSeconds(new Date('2026-12-08T10:00:30.500Z'), start, MINUTE)).toBe(30);
  });

  it('keys a counter by the SHA-256 of limiter and subject, never by the subject itself', () => {
    const key = counterKey('signIn.ip', '192.0.2.1');
    expect(key).toHaveLength(32);
    expect(key).toEqual(createHash('sha256').update('signIn.ip\u0000192.0.2.1').digest());
    expect(counterKey('signIn.ip', '192.0.2.1')).toEqual(key);
    expect(counterKey('setup.ip', '192.0.2.1')).not.toEqual(key);
    expect(counterKey('signIn.ip', '192.0.2.2')).not.toEqual(key);
  });

  it('has unique limiter names and covers the longest window in the clean-up', () => {
    const limits = Object.values(RATE_LIMITS).flat();
    expect(new Set(limits.map((limit) => limit.name)).size).toBe(limits.length);
    expect(LONGEST_WINDOW_MS).toBe(Math.max(...limits.map((limit) => limit.windowMs)));
  });

  it('slows sign-in per account progressively: each tier allows more hits over a longer window', () => {
    const tiers = RATE_LIMITS.signInAccount;
    for (let index = 1; index < tiers.length; index++) {
      expect(tiers[index]!.limit).toBeGreaterThan(tiers[index - 1]!.limit);
      expect(tiers[index]!.windowMs).toBeGreaterThan(tiers[index - 1]!.windowMs);
    }
  });
});
