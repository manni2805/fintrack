import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrolAuthenticator } from './mfa-support.js';
import {
  type BrowserSession,
  type SeededUser,
  TestClock,
  cookieHeader,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  makeAdministrator,
  seedHousehold,
  seedUser,
  sessionCookieOf,
  setDeactivated,
  signIn,
  testConfig,
  withSession,
} from './support.js';

const DAY = 24 * 60 * 60 * 1000;

describe('the users of the instance (S31, S32)', () => {
  const clock = new TestClock(new Date('2026-12-22T09:00:00.000Z'));
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let admin: SeededUser;
  let anna: SeededUser;
  let bernd: SeededUser;
  let session: BrowserSession;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    // Bernd was there first, so the order below is not the one of the tests.
    bernd = await seedUser(app, { email: 'bernd@example.org', name: 'Bernd' });
    admin = await seedUser(app, { email: 'admin@example.org', name: 'Der Admin' });
    anna = await seedUser(app, { email: 'anna@example.org', name: 'Anna' });
    for (const [index, { id }] of [bernd, admin, anna].entries()) {
      await dataSource.query('UPDATE app_user SET created_at = $2 WHERE id = $1', [
        id,
        new Date(Date.UTC(2026, 10, index + 1)),
      ]);
    }
    await makeAdministrator(dataSource, admin.id);
    session = await signIn(server, admin, '198.51.100.1');
  });

  afterAll(async () => {
    await app.close();
  });

  const get = (path: string, by: BrowserSession = session) =>
    request(server).get(`/api/admin/users${path}`).set('Cookie', cookieHeader(by.token));
  const summary = (user: SeededUser, values: Record<string, unknown>) => ({
    id: user.id,

    email: user.email,
    lastSignInAt: null,
    mfaEnabled: false,
    isInstanceAdmin: false,
    deactivated: false,
    ...values,
  });

  it('lists every account, the active ones first, then in the order they were created', async () => {
    const signedInAt = clock.now().toISOString();
    await setDeactivated(dataSource, bernd.id);
    await enrolAuthenticator(app, clock, anna);
    const response = await get('');
    await setDeactivated(dataSource, bernd.id, false);
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual([
      summary(admin, {
        name: 'Der Admin',
        createdAt: '2026-11-02T00:00:00.000Z',
        lastSignInAt: signedInAt,
        isInstanceAdmin: true,
      }),
      summary(anna, { name: 'Anna', createdAt: '2026-11-03T00:00:00.000Z', mfaEnabled: true }),
      summary(bernd, { name: 'Bernd', createdAt: '2026-11-01T00:00:00.000Z', deactivated: true }),
    ]);
  });

  it('shows one account with its sessions and the number of its households', async () => {
    await seedHousehold(app, { members: [{ userId: admin.id }, { userId: bernd.id }] });
    await signIn(server, bernd, '198.51.100.2');
    clock.advance(10 * DAY);
    await signIn(server, bernd, '198.51.100.3');
    session = await signIn(server, admin, '198.51.100.1');
    const signedInAt = clock.now().toISOString();
    const shown = async () => (await get(`/${bernd.id.toUpperCase()}`)).body as unknown;
    const expected = summary(bernd, {
      name: 'Bernd',
      createdAt: '2026-11-01T00:00:00.000Z',
      lastSignInAt: signedInAt,
      signInMethod: 'password',
      sessionCount: 2,
      householdCount: 2,
    });
    expect(await shown()).toEqual(expected);
    // The first session is 15 days without a request, so it has expired though its row is there.
    clock.advance(5 * DAY);
    expect(await shown()).toEqual({ ...expected, sessionCount: 1 });
    await setDeactivated(dataSource, bernd.id);
    expect(await shown()).toEqual({ ...expected, sessionCount: 0, deactivated: true });
    await setDeactivated(dataSource, bernd.id, false);
  });

  it('counts no pending sign-in as a session', async () => {
    const user = await seedUser(app, { email: 'pending@example.org' });
    await enrolAuthenticator(app, clock, user);
    const pre = await fetchCsrf(server, { ip: '198.51.100.4' });
    const login = await request(server)
      .post('/api/auth/login')
      .set(withSession(pre))
      .send({ email: user.email, password: user.password });
    expect(sessionCookieOf(login)).toBeDefined();
    expect((await get(`/${user.id}`)).body).toMatchObject({ sessionCount: 0, mfaEnabled: true });
  });

  it('shows an account without a password without a way of signing in', async () => {
    const user = await seedUser(app, { email: 'no-password@example.org' });
    await dataSource.query(
      `UPDATE app_user SET password_hash = NULL, password_pepper_id = NULL,
              password_changed_at = NULL WHERE id = $1`,
      [user.id],
    );
    expect((await get(`/${user.id}`)).body).toMatchObject({ signInMethod: null });
  });

  it('shows the administrator the own account', async () => {
    const response = await get(`/${admin.id}`);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: admin.id, isInstanceAdmin: true });
  });

  it.each([randomUUID(), 'not-a-uuid'])('answers 404 for %s', async (id) => {
    const response = await get(`/${id}`);
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
  });

  it('answers 401 without a session and 403 to everybody else', async () => {
    const other = await signIn(server, bernd, '198.51.100.5');
    for (const path of ['', `/${anna.id}`]) {
      const anonymous = await request(server).get(`/api/admin/users${path}`);
      expect(anonymous.status).toBe(401);
      const refused = await get(path, other);
      expect(refused.status).toBe(403);
      expect(refused.body).toMatchObject({ code: ErrorCode.FORBIDDEN });
    }
  });
});
