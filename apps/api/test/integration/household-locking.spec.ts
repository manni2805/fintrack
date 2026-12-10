import { createHash } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource, type QueryRunner } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type BrowserSession,
  type SeededUser,
  createTestApp,
  createTestDatabase,
  seedHousehold,
  seedUser,
  signIn,
  testConfig,
  withSession,
} from './support.js';
import { HouseholdInvitationsService } from '../../src/households/household-invitations.service.js';

/**
 * Household writes re-check the caller's membership under the lock of the household row (ADR
 * 0011). These tests hold that lock on a second connection, start a request, change the caller's
 * membership while the request waits, and release the lock: the request must see the change.
 */
describe('household writes under the household lock (ADR 0011)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let first: SeededUser;
  let second: SeededUser;
  let third: SeededUser;
  const session: Record<string, BrowserSession> = {};
  let shared: string;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()));
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    first = await seedUser(app, { email: 'first@example.org' });
    second = await seedUser(app, { email: 'second@example.org' });
    third = await seedUser(app, { email: 'third@example.org' });
    for (const user of [first, second, third]) session[user.id] = await signIn(server, user);
  });

  beforeEach(async () => {
    shared = await seedHousehold(app, {
      name: 'Wir zwei',
      members: [
        { userId: first.id, role: 'admin', canEdit: true },
        { userId: second.id, role: 'admin', canEdit: true },
      ],
    });
  });

  afterAll(async () => {
    await app.close();
  });

  const as = (user: SeededUser) => withSession(session[user.id]!);

  /** Waits until a request of the app waits for a row lock. */
  const lockWaitStarted = async () => {
    for (let attempt = 0; attempt < 400; attempt++) {
      const [row] = (await dataSource.query(
        `SELECT count(*)::int AS waiting FROM pg_stat_activity
          WHERE wait_event_type = 'Lock' AND datname = current_database()`,
      )) as { waiting: number }[];
      if (row!.waiting > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error('the request never waited for the row lock');
  };

  /**
   * Locks the household row (or the row `lock` names), starts the request, runs `change` while the request waits and then
   * commits, releasing the request.
   */
  const whileLocked = async (
    send: () => PromiseLike<request.Response>,
    change: (runner: QueryRunner) => Promise<unknown>,
    lock: [string, unknown[]] = ['SELECT 1 FROM household WHERE id = $1 FOR UPDATE', [shared]],
  ): Promise<request.Response> => {
    const runner = dataSource.createQueryRunner();
    await runner.connect();
    try {
      await runner.startTransaction();
      await runner.query(...lock);
      const pending = Promise.resolve(send());
      await lockWaitStarted();
      await change(runner);
      await runner.commitTransaction();
      return await pending;
    } finally {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      await runner.release();
    }
  };

  const demote = (runner: QueryRunner, user: SeededUser) =>
    runner.query(
      `UPDATE household_member SET role = 'member' WHERE household_id = $1 AND user_id = $2`,
      [shared, user.id],
    );

  const removeMember = (runner: QueryRunner, user: SeededUser) =>
    runner.query('DELETE FROM household_member WHERE household_id = $1 AND user_id = $2', [
      shared,
      user.id,
    ]);

  it('refuses to dissolve for an admin demoted while the request waited', async () => {
    const response = await whileLocked(
      () => request(server).delete(`/api/households/${shared}`).set(as(second)),
      (runner) => demote(runner, second),
    );
    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: ErrorCode.FORBIDDEN });
    const [row] = (await dataSource.query(
      'SELECT count(*)::int AS count FROM household WHERE id = $1',
      [shared],
    )) as { count: number }[];
    expect(row!.count).toBe(1);
  });

  it('refuses to rename for an admin demoted while the request waited', async () => {
    const response = await whileLocked(
      () =>
        request(server)
          .patch(`/api/households/${shared}`)
          .set(as(second))
          .send({ name: 'Nur ich' }),
      (runner) => demote(runner, second),
    );
    expect(response.status).toBe(403);
    const [row] = (await dataSource.query('SELECT name FROM household WHERE id = $1', [
      shared,
    ])) as { name: string }[];
    expect(row!.name).toBe('Wir zwei');
  });

  it('refuses an invitation link to an admin removed while the request waited', async () => {
    const response = await whileLocked(
      () =>
        request(server)
          .post(`/api/households/${shared}/invitations`)
          .set(as(second))
          .send({ canEdit: true }),
      (runner) => removeMember(runner, second),
    );
    expect(response.status).toBe(404);
    const [row] = (await dataSource.query(
      'SELECT count(*)::int AS count FROM household_invitation WHERE household_id = $1',
      [shared],
    )) as { count: number }[];
    expect(row!.count).toBe(0);
  });

  it('refuses to remove a member for an admin demoted while the request waited', async () => {
    const response = await whileLocked(
      () => request(server).delete(`/api/households/${shared}/members/${first.id}`).set(as(second)),
      (runner) => demote(runner, second),
    );
    expect(response.status).toBe(403);
    const members = (await dataSource.query(
      'SELECT user_id FROM household_member WHERE household_id = $1',
      [shared],
    )) as unknown[];
    expect(members).toHaveLength(2);
  });

  it('refuses a token that was renewed while the acceptance waited', async () => {
    const { id, token } = await app
      .get(HouseholdInvitationsService)
      .create(shared, first.id, { canEdit: false });
    const response = await whileLocked(
      () => request(server).post('/api/invitations/accept').set(as(third)).send({ token }),
      (runner) =>
        runner.query('UPDATE household_invitation SET token_hash = $2 WHERE id = $1', [
          id,
          createHash('sha256').update('renewed').digest(),
        ]),
    );
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: ErrorCode.INVITATION_INVALID });
    const members = (await dataSource.query(
      'SELECT user_id FROM household_member WHERE household_id = $1',
      [shared],
    )) as unknown[];
    expect(members).toHaveLength(2);
  });

  it('checks a new name under the lock of the user, as creating does', async () => {
    const response = await whileLocked(
      () =>
        request(server).patch(`/api/households/${shared}`).set(as(second)).send({ name: 'Urlaub' }),
      () => seedHousehold(app, { name: 'Urlaub', members: [{ userId: second.id, role: 'admin' }] }),
      ['SELECT 1 FROM app_user WHERE id = $1 FOR NO KEY UPDATE', [second.id]],
    );
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      code: ErrorCode.VALIDATION_FAILED,
      errors: { name: { code: 'HOUSEHOLD_NAME_TAKEN' } },
    });
  });
});
