import { DEFAULT_NOTIFICATION_PREFERENCES, ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type BrowserSession,
  type SeededUser,
  createTestApp,
  createTestDatabase,
  cookieHeader,
  seedUser,
  signIn,
  testConfig,
  withSession,
} from './support.js';

let counter = 0;

/** The notification settings in `GET` and `PATCH /api/me/preferences` (S19, ADR 0026). */
describe('notification settings', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), []);
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  const newUser = async (): Promise<{ user: SeededUser; session: BrowserSession }> => {
    counter += 1;
    const user = await seedUser(app, { email: `settings-${counter}@example.org` });
    return { user, session: await signIn(server, user, `192.0.2.${counter}`) };
  };
  const read = async (session: BrowserSession) =>
    (await request(server).get('/api/me/preferences').set('Cookie', cookieHeader(session.token)))
      .body as { notifications: unknown };
  const patch = (session: BrowserSession, notifications: unknown) =>
    request(server).patch('/api/me/preferences').set(withSession(session)).send({ notifications });
  const stored = async (user: SeededUser) =>
    (
      (await dataSource.query('SELECT notifications FROM user_preferences WHERE user_id = $1', [
        user.id,
      ])) as [{ notifications: unknown }]
    )[0].notifications;

  it('fills what is not stored, or does not fit, with the defaults', async () => {
    const { user, session } = await newUser();
    await dataSource.query('UPDATE user_preferences SET notifications = $2 WHERE user_id = $1', [
      user.id,
      { goalDue: { on: false, lead: 3 }, rateExecuted: 'no', retired: true },
    ]);
    expect((await read(session)).notifications).toEqual({
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      goalDue: { on: false, lead: 3 },
    });
  });

  it('changes the keys sent, keeps the others and answers with every key', async () => {
    const { user, session } = await newUser();
    const first = await patch(session, { goalDue: { on: false, lead: 3 }, lockScreen: 'full' });
    expect(first.status).toBe(200);
    expect(first.body.notifications).toEqual({
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      goalDue: { on: false, lead: 3 },
      lockScreen: 'full',
    });
    const second = await patch(session, { rateExecuted: false, goalDue: { on: true, lead: 1 } });
    expect(second.body.notifications).toEqual({
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      rateExecuted: false,
      goalDue: { on: true, lead: 1 },
      lockScreen: 'full',
    });
    expect((await read(session)).notifications).toEqual(second.body.notifications);
    // Only what the user chose is stored: a default that changes later reaches the other keys.
    expect(await stored(user)).toEqual({
      rateExecuted: false,
      goalDue: { on: true, lead: 1 },
      lockScreen: 'full',
    });
  });

  it('keeps the other preferences, and those of other users', async () => {
    const { session } = await newUser();
    const { session: other } = await newUser();
    await request(server).patch('/api/me/preferences').set(withSession(session)).send({
      theme: 'dark',
    });
    const response = await patch(session, { accountAttention: false });
    expect(response.body).toMatchObject({
      theme: 'dark',
      notifications: { accountAttention: false },
    });
    expect((await read(other)).notifications).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
  });

  it.each<[string, unknown, Record<string, string>]>([
    ['an unknown key', { email: true }, { 'notifications.email': 'UNKNOWN_FIELD' }],
    [
      'a lead time that is not offered',
      { rateReminder: { on: true, lead: 2 } },
      {
        'notifications.rateReminder.lead': 'IS_IN',
      },
    ],
    [
      'a lead time as text',
      { goalDue: { on: true, lead: '7' } },
      {
        'notifications.goalDue.lead': 'IS_IN',
      },
    ],
    [
      'a switch without its lead time',
      { goalDue: { on: false } },
      {
        'notifications.goalDue.lead': 'IS_IN',
      },
    ],
    [
      'an unknown key in a setting',
      { rateReminder: { on: true, lead: 1, sound: true } },
      {
        'notifications.rateReminder.sound': 'UNKNOWN_FIELD',
      },
    ],
    [
      'a setting that is no object',
      { rateReminder: true },
      {
        'notifications.rateReminder': 'IS_OBJECT',
      },
    ],
    [
      'a switch that is no boolean',
      { goalReached: 'yes' },
      {
        'notifications.goalReached': 'IS_BOOLEAN',
      },
    ],
    ['a switch that is null', { exemption80: null }, { 'notifications.exemption80': 'IS_BOOLEAN' }],
    [
      'an unknown lock screen',
      { lockScreen: 'everything' },
      {
        'notifications.lockScreen': 'IS_IN',
      },
    ],
    // An array is validated as an object too; its items are no settings.
    ['an array', [true], { notifications: 'IS_OBJECT', 'notifications.0': 'NESTED_VALIDATION' }],
    ['null', null, { notifications: 'IS_OBJECT' }],
  ])('rejects %s and changes nothing', async (_, notifications, errors) => {
    const { user, session } = await newUser();
    const response = await patch(session, notifications);
    expect(response.status).toBe(400);
    expect(response.body.code).toBe(ErrorCode.VALIDATION_FAILED);
    expect(
      Object.fromEntries(
        Object.entries(response.body.errors as Record<string, { code: string }>).map(
          ([field, { code }]) => [field, code],
        ),
      ),
    ).toEqual(errors);
    expect(await stored(user)).toEqual({});
  });

  it('needs a signed-in session', async () => {
    const response = await request(server)
      .patch('/api/me/preferences')
      .send({ notifications: { goalReached: false } });
    expect(response.status).toBe(401);
  });
});
