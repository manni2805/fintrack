import type { NestExpressApplication } from '@nestjs/platform-express';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SecondFactorReset } from '../../src/auth/mfa/second-factor-reset.service.js';
import { enrolAuthenticator } from './mfa-support.js';
import {
  type SeededUser,
  TestClock,
  auditEvents,
  createTestApp,
  createTestDatabase,
  seedUser,
  signIn,
  testConfig,
} from './support.js';

/** Removing the second factor of somebody else (ADR 0030); `cli.spec.ts` covers `mfa-reset`. */
describe('resetting the second factor for an administrator', () => {
  const clock = new TestClock(new Date('2026-12-22T09:00:00.000Z'));
  let app: NestExpressApplication;
  let dataSource: DataSource;
  let admin: SeededUser;
  let user: SeededUser;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    dataSource = app.get(DataSource);
    admin = await seedUser(app, { email: 'admin@example.org' });
    user = await seedUser(app, { email: 'user@example.org' });
  });

  afterAll(async () => {
    await app.close();
  });

  const reset = () =>
    dataSource.transaction((manager) =>
      app
        .get(SecondFactorReset)
        .reset(user.id, { origin: 'admin', actorUserId: admin.id, ip: '192.0.2.1' }, manager),
    );
  const resets = () => auditEvents(app, 'auth.mfa.reset');

  it('changes and records nothing without a second factor', async () => {
    expect(await reset()).toBeNull();
    expect(await resets()).toEqual([]);
  });

  it('ends the sessions and records who did it', async () => {
    await signIn(app.getHttpServer() as App, user, '203.0.113.1');
    await enrolAuthenticator(app, clock, user);
    expect(await reset()).toBe(1);
    expect(await dataSource.query('SELECT 1 FROM user_totp')).toEqual([]);
    expect(await resets()).toMatchObject([
      {
        actor_user_id: admin.id,
        target_type: 'app_user',
        target_id: user.id,
        meta: { origin: 'admin', ip: '192.0.2.1', endedSessions: 1 },
      },
    ]);
  });
});
