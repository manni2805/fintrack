import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  LONGEST_WINDOW_MS,
  RATE_LIMITS,
  addressSubject,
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

  it('slows sign-in per account and address progressively: each tier allows more over a longer window', () => {
    const tiers = RATE_LIMITS.signInAccountIp;
    for (let index = 1; index < tiers.length; index++) {
      expect(tiers[index]!.limit).toBeGreaterThan(tiers[index - 1]!.limit);
      expect(tiers[index]!.windowMs).toBeGreaterThan(tiers[index - 1]!.windowMs);
    }
  });

  it('never lets one address reach the account-wide limit (no lock-out by one attacker)', () => {
    const { signInIp, signInAccount } = RATE_LIMITS;
    expect(signInAccount.windowMs % signInIp.windowMs).toBe(0);
    const mostFromOneAddress = signInIp.limit * (signInAccount.windowMs / signInIp.windowMs);
    expect(mostFromOneAddress).toBeLessThan(signInAccount.limit);
  });
});

describe('addressSubject', () => {
  it.each([
    ['192.0.2.1', '192.0.2.1'],
    ['::ffff:192.0.2.1', '192.0.2.1'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
    ['2001:db8:1:2::abcd', '2001:db8:1:2::/64'],
    ['2001:0DB8:0001:0002:ffff::1', '2001:db8:1:2::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
    ['fe80::1:2:3:4', 'fe80:0:0:0::/64'],
    ['unknown', 'unknown'],
  ])('counts %s as %s', (ip, subject) => {
    expect(addressSubject(ip)).toBe(subject);
  });
});
