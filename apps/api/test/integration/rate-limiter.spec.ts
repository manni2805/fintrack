import type { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RateLimiter } from '../../src/auth/rate-limit/rate-limiter.js';
import { TestClock, createTestApp, createTestDatabase, testConfig } from './support.js';

const MINUTE = 60 * 1000;
const IP = '203.0.113.7';

describe('RateLimiter: giving an attempt back', () => {
  const clock = new TestClock(new Date('2026-12-14T09:00:00.000Z'));
  const limit = { name: 'test.giveBack', limit: 3, windowMs: 15 * MINUTE };
  let app: NestExpressApplication;
  let limiter: RateLimiter;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    limiter = app.get(RateLimiter);
  });

  afterAll(async () => {
    await app.close();
  });

  const refused = expect.objectContaining({ status: 429 });

  it('returns exactly one attempt, not the others', async () => {
    const check = [{ limit, subject: 'one' }];
    await limiter.consume(check, IP);
    await limiter.consume(check, IP);
    await limiter.giveBack(await limiter.consume(check, IP));
    await limiter.consume(check, IP);
    await expect(limiter.consume(check, IP)).rejects.toEqual(refused);
  });

  it('returns it to the window it was counted in', async () => {
    const check = [{ limit, subject: 'window' }];
    const late = await limiter.consume(check, IP);
    clock.advance(15 * MINUTE);
    for (let attempt = 0; attempt < 3; attempt += 1) await limiter.consume(check, IP);
    await limiter.giveBack(late);
    await expect(limiter.consume(check, IP)).rejects.toEqual(refused);
  });

  it('is part of the transaction it is given', async () => {
    const check = [{ limit, subject: 'transaction' }];
    await limiter.consume(check, IP);
    await limiter.consume(check, IP);
    const third = await limiter.consume(check, IP);
    await expect(
      app.get(DataSource).transaction(async (manager) => {
        await limiter.giveBack(third, manager);
        throw new Error('rolled back');
      }),
    ).rejects.toThrow('rolled back');
    await expect(limiter.consume(check, IP)).rejects.toEqual(refused);
  });

  it('does nothing when the counter was cleared meanwhile', async () => {
    const check = [{ limit, subject: 'cleared' }];
    const counted = await limiter.consume(check, IP);
    await limiter.reset(check);
    await limiter.giveBack(counted);
    for (let attempt = 0; attempt < 3; attempt += 1) await limiter.consume(check, IP);
    await expect(limiter.consume(check, IP)).rejects.toEqual(refused);
  });

  it('keeps count when attempts are counted and returned at the same time', async () => {
    const check = [{ limit: { ...limit, limit: 50 }, subject: 'parallel' }];
    await Promise.all(
      Array.from({ length: 20 }, async () => limiter.giveBack(await limiter.consume(check, IP))),
    );
    for (let attempt = 0; attempt < 50; attempt += 1) await limiter.consume(check, IP);
    await expect(limiter.consume(check, IP)).rejects.toEqual(refused);
  });
});
