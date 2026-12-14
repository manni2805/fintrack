import type { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TotpStartupCheck } from '../../src/auth/mfa/totp-startup-check.js';
import { captureLogs, createTestApp, createTestDatabase, seedUser, testConfig } from './support.js';

describe('authenticator start-up check (ADR 0024)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const config = testConfig(await createTestDatabase(), {
      pepper: {
        id: 2,
        value: 'integration-test-pepper-0123456789abcdef',
        previous: { id: 1, value: 'integration-test-previous-pepper-0123456789' },
      },
    });
    app = await createTestApp(config);
  });

  afterAll(async () => {
    await app.close();
  });

  const run = async () => {
    const logs = await captureLogs(() => app.get(TotpStartupCheck).run());
    const records = logs
      .trim()
      .split('\n')
      .filter((line) => line.startsWith('{'))
      .map((line) => JSON.parse(line) as { level: string; message: string; params?: unknown });
    return { logs, records };
  };

  const insert = async (email: string, pepperId: number, confirmed = true) => {
    const user = await seedUser(app, { email });
    await app.get(DataSource).query(
      `INSERT INTO user_totp (user_id, secret, secret_pepper_id, created_at, confirmed_at, last_step)
       VALUES ($1, $2, $3, now(), $4, $5)`,
      [user.id, Buffer.alloc(48, 1), pepperId, confirmed ? new Date() : null, confirmed ? 1 : null],
    );
    return user;
  };

  it('is quiet about a problem while every secret can be read', async () => {
    await insert('current@example.org', 2);
    await insert('previous@example.org', 1);
    // Not finished: nobody signs in with it.
    await insert('unfinished@example.org', 9, false);
    expect((await run()).records).toEqual([
      expect.objectContaining({ level: 'log', params: { users: 0 } }),
    ]);
  });

  it('logs how many users have a secret of an unknown pepper, without naming them', async () => {
    const lost = [await insert('lost-one@example.org', 7), await insert('lost-two@example.org', 9)];
    const { logs, records } = await run();
    expect(records).toEqual([
      expect.objectContaining({
        level: 'warn',
        message: expect.stringContaining('recovery code'),
        params: { users: 2 },
      }),
    ]);
    expect(logs).not.toContain('lost-');
    for (const user of lost) expect(logs).not.toContain(user.id);
  });

  it('runs at the start', async () => {
    const logs = await captureLogs(() => app.get(TotpStartupCheck).onApplicationBootstrap());
    expect(logs).toContain('"users":2');
  });
});
