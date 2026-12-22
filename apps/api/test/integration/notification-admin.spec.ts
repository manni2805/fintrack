import { randomUUID } from 'node:crypto';
import {
  type AdminNotificationEvent,
  ErrorCode,
  NOTIFICATIONS_KEPT,
  type NotificationListResponse,
} from '@fintrack/shared';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { NotificationsService } from '../../src/notifications/notifications.service.js';
import { AdminTestApp } from './admin-support.js';
import {
  type BrowserSession,
  type SeededUser,
  cookieHeader,
  createTestDatabase,
  undoThrough,
  withSession,
} from './support.js';

/** What the administrator did with an account, told to the person (ADR 0030, ADR 0026). */
describe('notifications of the administration', () => {
  const t = new AdminTestApp();
  let person: SeededUser;
  let session: BrowserSession;

  beforeAll(() => t.start());
  afterAll(() => t.app.close());

  beforeEach(async () => {
    person = await t.newUser();
    session = await t.signIn(person);
  });

  const tell = (event: AdminNotificationEvent) =>
    t.dataSource.transaction((manager) =>
      t.app.get(NotificationsService).adminActivity(manager, person.id, event),
    );
  const read = async (by = session) =>
    (await request(t.server).get('/api/notifications').set('Cookie', cookieHeader(by.token)))
      .body as NotificationListResponse;

  it('reach the person without a household and without a name', async () => {
    await tell('passwordLinkCreated');
    t.clock.advance(1000);
    await tell('secondFactorReset');
    expect(await read()).toEqual({
      unreadCount: 2,
      items: ['secondFactorReset', 'passwordLinkCreated'].map((event) => ({
        id: expect.any(String),
        householdId: null,
        kind: 'admin',
        params: { event },
        target: {},
        createdAt: expect.any(String),
        readAt: null,
      })),
    });
    expect((await read(t.session)).items).toEqual([]);
  });

  it('are told every time, also twice on one day', async () => {
    await tell('passwordLinkCreated');
    await tell('passwordLinkCreated');
    expect((await read()).unreadCount).toBe(2);
  });

  it('cannot be turned off', async () => {
    await t.dataSource.query('UPDATE user_preferences SET notifications = $2 WHERE user_id = $1', [
      person.id,
      { admin: false, householdActivity: false },
    ]);
    await tell('secondFactorReset');
    expect((await read()).unreadCount).toBe(1);
  });

  it('can be marked as read, one and all, only by the person', async () => {
    await tell('passwordLinkCreated');
    await tell('secondFactorReset');
    const [first] = (await read()).items;
    const mark = (by: BrowserSession) =>
      request(t.server)
        .patch(`/api/notifications/${first!.id}`)
        .set(withSession(by))
        .send({ read: true });
    const other = await mark(t.session);
    expect(other.status).toBe(404);
    expect(other.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
    expect((await mark(session)).body).toMatchObject({ householdId: null, kind: 'admin' });
    expect((await read()).unreadCount).toBe(1);
    await request(t.server).post('/api/notifications/read-all').set(withSession(session));
    expect((await read()).unreadCount).toBe(0);
  });

  it('count towards the limit of kept notifications', async () => {
    for (let index = 0; index <= NOTIFICATIONS_KEPT; index += 1) {
      t.clock.advance(1);
      await tell(index === 0 ? 'secondFactorReset' : 'passwordLinkCreated');
    }
    const { items } = await read();
    expect(items).toHaveLength(NOTIFICATIONS_KEPT);
    expect(items.map(({ params }) => params.event)).not.toContain('secondFactorReset');
  });

  it('go with the account', async () => {
    await tell('secondFactorReset');
    await t.dataSource.query('DELETE FROM household WHERE id = $1', [person.householdId]);
    await t.dataSource.query('DELETE FROM app_user WHERE id = $1', [person.id]);
    expect(
      await t.dataSource.query('SELECT 1 FROM notification WHERE user_id = $1', [person.id]),
    ).toEqual([]);
  });
});

describe('the migration of the notifications of the administration', () => {
  const MIGRATION = 'AdminNotifications1797380000000';
  let dataSource: DataSource;
  const [user, household] = [randomUUID(), randomUUID()];

  beforeAll(async () => {
    dataSource = new DataSource(createDataSourceOptions(await createTestDatabase()));
    await dataSource.initialize();
    await dataSource.runMigrations({ transaction: 'each' });
    await undoThrough(dataSource, MIGRATION);
    await dataSource.query(
      `INSERT INTO app_user (id, email, name) VALUES ($1, 'erika@example.org', 'Erika')`,
      [user],
    );
    await dataSource.query(
      `INSERT INTO household (id, name, is_private) VALUES ($1, 'Wir zwei', false)`,
      [household],
    );
    await dataSource.query(
      `INSERT INTO household_member (household_id, user_id, role) VALUES ($1, $2, 'admin')`,
      [household, user],
    );
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  const insert = (kind: string, householdId: string | null) =>
    dataSource.query(
      `INSERT INTO notification (id, user_id, household_id, kind, subject_id, about_date, params,
                                 target, created_at)
       VALUES (gen_random_uuid(), $1, $2, $3, gen_random_uuid(), '2026-12-22', '{}', '{}', now())`,
      [user, householdId, kind],
    );
  const kinds = async () =>
    (
      (await dataSource.query('SELECT kind FROM notification ORDER BY kind')) as { kind: string }[]
    ).map(({ kind }) => kind);

  it('keeps what is there, and only the new kind has no household', async () => {
    await insert('goalReached', household);
    await dataSource.runMigrations({ transaction: 'each' });
    expect(await kinds()).toEqual(['goalReached']);
    await insert('admin', null);
    await insert('exemption80', household);
    await expect(insert('admin', household)).rejects.toThrow(/ck_notification_household_id/);
    await expect(insert('goalReached', null)).rejects.toThrow(/ck_notification_household_id/);
  });

  it('deletes only the new kind when it is reverted', async () => {
    await undoThrough(dataSource, MIGRATION);
    expect(await kinds()).toEqual(['exemption80', 'goalReached']);
    await expect(insert('goalReached', null)).rejects.toThrow(/null value/);
    await dataSource.runMigrations({ transaction: 'each' });
  });
});
