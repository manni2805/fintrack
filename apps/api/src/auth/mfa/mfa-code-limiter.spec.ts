import { describe, expect, it, vi } from 'vitest';
import type { CountedAttempt, RateLimiter } from '../rate-limit/rate-limiter.js';
import { RATE_LIMITS } from '../rate-limit/rate-limits.js';
import { MfaCodeLimiter } from './mfa-code-limiter.js';

const USER = '11111111-1111-4111-8111-111111111111';

/** The limits that one code counts for at the sign-in. */
async function countedFor(code: string) {
  const consume = vi.fn<RateLimiter['consume']>(() => Promise.resolve([] as CountedAttempt[]));
  const limiter = new MfaCodeLimiter({ consume } as unknown as RateLimiter);
  await limiter.count(USER, code, '203.0.113.1', 'signIn');
  return consume.mock.calls.flatMap(([attempts]) => attempts.map(({ limit }) => limit));
}

describe('which codes count for the account (ADR 0024)', () => {
  it.each([
    '0123-4567-89AB-CDEF',
    '0123456789abcdef',
    ' 0123 4567 89ab cdef ',
    '0123–4567—89AB-CDEF',
    'OI23-4567-89AB-CDEF',
    'ol23-4567-89ab-cdef',
    '1234567890123456',
  ])('not a recovery code, however it is typed: %j', async (code) => {
    expect(await countedFor(code)).toEqual([]);
  });

  it.each(['123456', '123 456', 'U123-4567-89AB-CDEF', '0123-4567-89AB', 'no code at all'])(
    'the six digits of the app and everything else: %j',
    async (code) => {
      expect(await countedFor(code)).toEqual([
        RATE_LIMITS.mfaVerifyAccount,
        RATE_LIMITS.mfaVerifyAccountDay,
      ]);
    },
  );
});
