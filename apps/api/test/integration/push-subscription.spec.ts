import { ErrorCode } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PasswordResetLinks } from '../../src/auth/password/password-reset-links.js';
import { MAX_PUSH_SUBSCRIPTIONS } from '../../src/push/push-subscriptions.service.js';
import { TestDevice, testVapidKeys } from '../push-support.js';
import type { Person } from './account-support.js';
import { NotificationsTestApp } from './notification-support.js';
import {
  type BrowserSession,
  SAME_ORIGIN,
  cookieHeader,
  fetchCsrf,
  makeAdministrator,
  seedUser,
  sessionCookieOf,
  signIn,
  withSession,
} from './support.js';

const PATH = '/push/subscription';

/** POST and DELETE /api/push/subscription, and how every end of a session ends them (ADR 0031). */
describe('the devices with Web Push', () => {
  const t = new NotificationsTestApp();

  beforeAll(() => t.start({ webPush: testVapidKeys() }));
  afterAll(() => t.stop());
  beforeEach(async () => {
    await t.dataSource.query('DELETE FROM push_subscription');
    await t.dataSource.query('DELETE FROM rate_limit_counter');
  });

  const register = async (person: Person, device: TestDevice): Promise<void> => {
    const response = await t.send(person, 'post', PATH).send(device.subscription);
    expect([response.status, response.body]).toEqual([204, {}]);
  };
  const registerWith = async (session: BrowserSession, device: TestDevice): Promise<void> => {
    await request(t.server)
      .post(`/api${PATH}`)
      .set(withSession(session))
      .send(device.subscription)
      .expect(204);
  };
  /** Who has which endpoint. */
  const stored = async (): Promise<{ user_id: string; endpoint: string }[]> =>
    (await t.dataSource.query(
      'SELECT user_id, endpoint FROM push_subscription ORDER BY created_at, id',
    )) as { user_id: string; endpoint: string }[];
  const endpoints = async () => (await stored()).map((row) => row.endpoint).sort();

  describe('POST', () => {
    it('stores the device for the user and this session', async () => {
      const device = new TestDevice();
      await register('viewer', device);
      const [row] = (await t.dataSource.query('SELECT * FROM push_subscription')) as object[];
      expect(row).toMatchObject({
        user_id: t.users.viewer.id,
        endpoint: device.endpoint,
        p256dh: device.subscription.keys.p256dh,
        auth: device.subscription.keys.auth,
        created_at: t.clock.now(),
      });
    });

    it('replaces the endpoint of the session', async () => {
      const [old, renewed] = [new TestDevice(), new TestDevice()];
      await register('viewer', old);
      await register('viewer', renewed);
      await register('viewer', renewed);
      expect(await endpoints()).toEqual([renewed.endpoint]);
    });

    it('moves an endpoint to the user who registers it on the same browser', async () => {
      const shared = new TestDevice();
      await register('viewer', shared);
      await register('editor', shared);
      expect(await stored()).toEqual([{ user_id: t.users.editor.id, endpoint: shared.endpoint }]);
    });

    it('keeps one owner when two users register one endpoint at the same moment', async () => {
      const shared = new TestDevice();
      const answers = await Promise.all(
        (['viewer', 'editor', 'admin'] as const).map((person) =>
          t.send(person, 'post', PATH).send(shared.subscription),
        ),
      );
      expect(answers.map(({ status }) => status)).toEqual([204, 204, 204]);
      expect(await stored()).toHaveLength(1);
    });

    it('answers a repeated request at the same moment', async () => {
      const devices = [new TestDevice(), new TestDevice(), new TestDevice()];
      const answers = await Promise.all(
        devices.map((device) => t.send('viewer', 'post', PATH).send(device.subscription)),
      );
      expect(answers.map(({ status }) => status)).toEqual([204, 204, 204]);
      expect(await stored()).toHaveLength(1);
    });

    it(`keeps the newest ${MAX_PUSH_SUBSCRIPTIONS} devices of a user and those of others`, async () => {
      const other = new TestDevice();
      await register('editor', other);
      const devices: TestDevice[] = [];
      for (let n = 0; n <= MAX_PUSH_SUBSCRIPTIONS; n += 1) {
        t.clock.advance(1000);
        // Every sign-in counts for the limit of its address.
        const session = await signIn(t.server, t.users.viewer, `198.51.100.${n + 1}`);
        const device = new TestDevice();
        await registerWith(session, device);
        devices.push(device);
      }
      const kept = devices.slice(1).map((device) => device.endpoint);
      expect(await endpoints()).toEqual([...kept, other.endpoint].sort());
    });

    it.each([
      ['another host', { endpoint: 'https://example.org/push' }, 'endpoint', 'IS_PUSH_ENDPOINT'],
      [
        'a host in the network of the containers',
        { endpoint: 'https://postgres/x' },
        'endpoint',
        'IS_PUSH_ENDPOINT',
      ],
      [
        'http',
        { endpoint: 'http://fcm.googleapis.com/fcm/send/x' },
        'endpoint',
        'IS_PUSH_ENDPOINT',
      ],
      ['no endpoint', { endpoint: undefined }, 'endpoint', 'IS_PUSH_ENDPOINT'],
      ['no keys', { keys: undefined }, 'keys', 'IS_DEFINED'],
      ['keys that are no object', { keys: 'x' }, 'keys', 'IS_OBJECT'],
      [
        'a short secret',
        { keys: { ...new TestDevice().subscription.keys, auth: 'x' } },
        'keys.auth',
        'IS_PUSH_AUTH_SECRET',
      ],
      [
        'a wrong key',
        { keys: { ...new TestDevice().subscription.keys, p256dh: 'x' } },
        'keys.p256dh',
        'IS_PUSH_PUBLIC_KEY',
      ],
      ['an unknown field', { userId: 'x' }, 'userId', 'UNKNOWN_FIELD'],
    ])('answers 400 for %s and stores nothing', async (_name, change, field, code) => {
      const body = { ...new TestDevice().subscription, ...change };
      const response = await t.send('viewer', 'post', PATH).send(body);
      expect(response.status).toBe(400);
      expect(response.body.code).toBe(ErrorCode.VALIDATION_FAILED);
      const errors = (response.body as { errors: Record<string, { code: string }> }).errors;
      expect(errors[field]?.code).toBe(code);
      expect(await stored()).toEqual([]);
    });

    it('needs a session and the CSRF token', async () => {
      const { subscription } = new TestDevice();
      const cookie = { Cookie: cookieHeader(t.sessionOf('viewer').token), ...SAME_ORIGIN };
      for (const method of ['post', 'delete'] as const) {
        const call = () => request(t.server)[method](`/api${PATH}`);
        const anonymous = await call().set(SAME_ORIGIN).send();
        expect([anonymous.status, anonymous.body.code]).toEqual([401, ErrorCode.UNAUTHENTICATED]);
        const forged = await call().set(cookie).send(subscription);
        expect([forged.status, forged.body.code]).toEqual([403, ErrorCode.CSRF_INVALID]);
      }
      expect(await stored()).toEqual([]);
    });

    it('is limited per account', async () => {
      const device = new TestDevice();
      for (let n = 0; n < 30; n += 1) await register('viewer', device);
      const response = await t.send('viewer', 'post', PATH).send(device.subscription);
      expect([response.status, response.body.code]).toEqual([429, ErrorCode.RATE_LIMITED]);
      await register('editor', device);
    });
  });

  describe('DELETE', () => {
    it('removes only the device of this session, also when there is none', async () => {
      const [own, elsewhere, other] = [new TestDevice(), new TestDevice(), new TestDevice()];
      await register('viewer', own);
      await registerWith(await signIn(t.server, t.users.viewer, '198.51.100.80'), elsewhere);
      await register('editor', other);
      for (let n = 0; n < 2; n += 1) {
        await t.send('viewer', 'delete', PATH).expect(204);
        expect(await endpoints()).toEqual([elsewhere.endpoint, other.endpoint].sort());
      }
    });
  });

  describe('the end of a session', () => {
    let session: BrowserSession;
    let ip = 100;

    beforeEach(async () => {
      ip += 1;
      session = await signIn(t.server, t.users.viewer, `198.51.100.${ip}`);
      await registerWith(session, new TestDevice());
      await register('editor', new TestDevice());
    });
    const owners = async () => (await stored()).map((row) => row.user_id);

    it('by signing out', async () => {
      await request(t.server).post('/api/auth/logout').set(withSession(session)).expect(204);
      expect(await owners()).toEqual([t.users.editor.id]);
    });

    it('by “Sign out everywhere else”, but not on this device', async () => {
      await register('viewer', new TestDevice());
      expect(await owners()).toHaveLength(3);
      await t.send('viewer', 'delete', '/me/sessions').expect(204);
      expect((await owners()).sort()).toEqual([t.users.editor.id, t.users.viewer.id].sort());
    });

    it('by signing in as somebody else in the same browser', async () => {
      const response = await request(t.server)
        .post('/api/auth/login')
        .set(withSession(await fetchCsrf(t.server, { token: session.token })))
        .send({ email: t.users.admin.email, password: t.users.admin.password });
      expect(response.status).toBe(200);
      expect(await owners()).toEqual([t.users.editor.id]);
    });

    it.each(['deactivate', 'sign-out'])('by the administrator (%s)', async (action) => {
      const person = await seedUser(t.app, { email: `${action}@example.org` });
      await registerWith(
        await signIn(t.server, person, `198.51.100.${(ip += 1)}`),
        new TestDevice(),
      );
      expect(await owners()).toContain(person.id);
      await makeAdministrator(t.dataSource, t.users.admin.id);
      await t.send('admin', 'post', `/admin/users/${person.id}/${action}`).expect(204);
      expect(await owners()).not.toContain(person.id);
    });

    it('by a password reset with a link', async () => {
      const { link } = await t.app
        .get(PasswordResetLinks)
        .create({ userId: t.users.viewer.id, origin: 'cli' });
      const pre = await fetchCsrf(t.server, { ip: '198.51.100.90' });
      await request(t.server)
        .post('/api/auth/password/reset')
        .set(withSession(pre))
        .send({ token: link.split('#token=')[1], password: t.users.viewer.password })
        .expect((response) => expect(response.status).toBeLessThan(300));
      expect(await owners()).toEqual([t.users.editor.id]);
    });

    it('by deleting the account', async () => {
      const person = await seedUser(t.app, { email: 'gone@example.org' });
      const own = await signIn(t.server, person, '198.51.100.91');
      await registerWith(own, new TestDevice());
      await request(t.server)
        .post('/api/auth/account/deletion')
        .set(withSession(own))
        .send({ currentPassword: person.password })
        .expect(204);
      expect(await owners()).not.toContain(person.id);
    });

    it('but a new password on this device keeps its Web Push', async () => {
      const [before] = (await t.dataSource.query(
        'SELECT session_id FROM push_subscription WHERE user_id = $1',
        [t.users.viewer.id],
      )) as { session_id: string }[];
      const response = await request(t.server)
        .put('/api/auth/password')
        .set(withSession(session))
        .send({
          currentPassword: t.users.viewer.password,
          newPassword: 'a fresh and rather long one',
        });
      expect(response.status).toBe(204);
      expect(sessionCookieOf(response)).not.toBe(session.token);
      const [after] = (await t.dataSource.query(
        'SELECT session_id FROM push_subscription WHERE user_id = $1',
        [t.users.viewer.id],
      )) as { session_id: string }[];
      expect(after?.session_id).toBeDefined();
      expect(after?.session_id).not.toBe(before?.session_id);
    });
  });
});

describe('without VAPID keys', () => {
  const t = new NotificationsTestApp();
  beforeAll(() => t.start());
  afterAll(() => t.stop());

  it('no device can register, and turning it off still works', async () => {
    const response = await t.send('viewer', 'post', PATH).send(new TestDevice().subscription);
    expect([response.status, response.body.code]).toEqual([409, ErrorCode.PUSH_DISABLED]);
    await t.send('viewer', 'delete', PATH).expect(204);
    expect(await t.dataSource.query('SELECT 1 FROM push_subscription')).toEqual([]);
  });
});
