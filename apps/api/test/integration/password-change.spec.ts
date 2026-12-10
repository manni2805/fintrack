import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PasswordResetLinks } from '../../src/auth/password/password-reset-links.js';
import {
  type BrowserSession,
  SAME_ORIGIN,
  TestClock,
  cookieHeader,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedUser,
  sessionCookieOf,
  signIn,
  testConfig,
  withSession,
} from './support.js';

const NEW_PASSWORD = 'a fresh and rather long passphrase';
let ipCounter = 0;
const clientIp = () => `198.51.100.${++ipCounter}`;

describe('PUT /api/auth/password (B25, ADR 0012)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  const clock = new TestClock(new Date('2026-12-10T11:00:00.000Z'));

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  const change = (session: BrowserSession, body: Record<string, unknown>, ip?: string) =>
    request(server).put('/api/auth/password').set(withSession(session, ip)).send(body);

  const me = (token: string) =>
    request(server).get('/api/auth/me').set('Cookie', cookieHeader(token));

  const canSignIn = async (email: string, password: string) => {
    const pre = await fetchCsrf(server, { ip: clientIp() });
    const response = await request(server)
      .post('/api/auth/login')
      .set(withSession(pre))
      .send({ email, password });
    return response.status === 204;
  };

  it('sets the new password, rotates this session and ends all others', async () => {
    const user = await seedUser(app, { email: 'change@example.org' });
    const bystanderUser = await seedUser(app, { email: 'change-bystander@example.org' });
    const ip = clientIp();
    const current = await signIn(server, user, ip);
    const other = await signIn(server, user, clientIp());
    const bystander = await signIn(server, bystanderUser, clientIp());
    const { link } = await app.get(PasswordResetLinks).create({ userId: user.id, origin: 'cli' });

    clock.advance(60_000);
    const response = await change(
      current,
      { currentPassword: user.password, newPassword: NEW_PASSWORD },
      ip,
    );
    expect(response.status).toBe(204);
    const rotated = sessionCookieOf(response);
    expect(rotated).toBeDefined();
    expect(rotated).not.toBe(current.token);

    expect((await me(current.token)).status).toBe(401);
    expect((await me(other.token)).status).toBe(401);
    expect((await me(rotated!)).status).toBe(200);
    expect((await me(bystander.token)).status).toBe(200);

    // The new session needs its new CSRF token; the old one no longer works.
    const stale = await request(server)
      .post('/api/auth/logout')
      .set({ ...SAME_ORIGIN, Cookie: cookieHeader(rotated!), 'X-CSRF-Token': current.csrfToken });
    expect(stale.status).toBe(403);
    const fresh = await fetchCsrf(server, { token: rotated!, ip });
    expect(fresh.token).toBe(rotated);
    expect(fresh.csrfToken).not.toBe(current.csrfToken);

    expect(await canSignIn(user.email, user.password)).toBe(false);
    expect(await canSignIn(user.email, NEW_PASSWORD)).toBe(true);

    const [row] = await dataSource.query('SELECT password_changed_at FROM app_user WHERE id = $1', [
      user.id,
    ]);
    expect(row.password_changed_at).toEqual(clock.now());
    // An unused reset link stops working once the password changed.
    expect(
      await dataSource.query('SELECT id FROM password_reset_token WHERE user_id = $1', [user.id]),
    ).toEqual([]);
    const resetToken = link.split('#token=')[1]!;
    const pre = await fetchCsrf(server, { ip: clientIp() });
    const reset = await request(server)
      .post('/api/auth/password/reset')
      .set(withSession(pre))
      .send({ token: resetToken, password: 'a password from the old link' });
    expect(reset.status).toBe(404);

    const [session] = await dataSource.query(
      'SELECT reauthenticated_at FROM user_session WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1',
      [user.id],
    );
    expect(session.reauthenticated_at).toEqual(clock.now());
    const [event] = await dataSource.query(
      `SELECT actor_user_id, target_type, target_id, meta FROM audit_event WHERE action = 'auth.password.changed' AND actor_user_id = $1`,
      [user.id],
    );
    expect(event).toEqual({
      actor_user_id: user.id,
      target_type: 'app_user',
      target_id: user.id,
      meta: { ip, endedSessions: 1 },
    });
  });

  it('answers a wrong current password with a field error and changes nothing', async () => {
    const user = await seedUser(app, { email: 'wrong-current@example.org' });
    const ip = clientIp();
    const session = await signIn(server, user, ip);
    const response = await change(
      session,
      { currentPassword: 'not the current password', newPassword: NEW_PASSWORD },
      ip,
    );
    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
      code: ErrorCode.VALIDATION_FAILED,
      params: {},
      errors: { currentPassword: { code: 'CURRENT_PASSWORD_INCORRECT', params: {} } },
    });
    expect((await me(session.token)).status).toBe(200);
    expect(await canSignIn(user.email, user.password)).toBe(true);
    const [event] = await dataSource.query(
      `SELECT actor_user_id, meta FROM audit_event WHERE action = 'auth.password.changeFailed' AND actor_user_id = $1`,
      [user.id],
    );
    expect(event).toEqual({ actor_user_id: user.id, meta: { ip } });
  });

  it('reports a wrong current password and a refused new one together', async () => {
    const user = await seedUser(app, { email: 'both-wrong@example.org' });
    const session = await signIn(server, user, clientIp());
    const response = await change(session, { currentPassword: 'nope', newPassword: 'short' });
    expect(response.status).toBe(400);
    expect(response.body.errors).toEqual({
      currentPassword: { code: 'CURRENT_PASSWORD_INCORRECT', params: {} },
      newPassword: { code: 'PASSWORD_TOO_SHORT', params: { min: 12 } },
    });
  });

  it.each([
    [{ newPassword: 'zu kurz' }, 'newPassword', 'PASSWORD_TOO_SHORT'],
    [{ newPassword: 'y'.repeat(129) }, 'newPassword', 'PASSWORD_TOO_LONG'],
    [{ newPassword: 'PasswordPassword' }, 'newPassword', 'PASSWORD_TOO_COMMON'],
    [{ newPassword: undefined }, 'newPassword', 'IS_STRING'],
    [{ currentPassword: undefined }, 'currentPassword', 'IS_STRING'],
    [{ userId: 'someone else' }, 'userId', 'UNKNOWN_FIELD'],
  ])('rejects %j', async (patch, field, code) => {
    const user = await seedUser(app, { email: `invalid-${++ipCounter}@example.org` });
    const session = await signIn(server, user, clientIp());
    const response = await change(session, {
      currentPassword: user.password,
      newPassword: NEW_PASSWORD,
      ...patch,
    });
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      code: ErrorCode.VALIDATION_FAILED,
      errors: { [field]: { code } },
    });
    expect((await me(session.token)).status).toBe(200);
  });

  it('needs a signed-in session', async () => {
    const pre = await fetchCsrf(server, { ip: clientIp() });
    const response = await change(pre, {
      currentPassword: 'whatever it is',
      newPassword: NEW_PASSWORD,
    });
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
  });

  it('needs the CSRF token', async () => {
    const user = await seedUser(app, { email: 'change-csrf@example.org' });
    const session = await signIn(server, user, clientIp());
    const response = await request(server)
      .put('/api/auth/password')
      .set({ ...SAME_ORIGIN, Cookie: cookieHeader(session.token) })
      .send({ currentPassword: user.password, newPassword: NEW_PASSWORD });
    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
  });

  it('allows 5 attempts per 15 minutes per account and clears them on success', async () => {
    const user = await seedUser(app, { email: 'change-limit@example.org' });
    const session = await signIn(server, user, clientIp());
    const wrong = { currentPassword: 'a wrong current password', newPassword: NEW_PASSWORD };
    for (let index = 0; index < 4; index++) {
      expect((await change(session, wrong, clientIp())).status).toBe(400);
    }
    // The fifth attempt is correct: allowed, and it clears the counter of the account.
    const success = await change(session, {
      currentPassword: user.password,
      newPassword: NEW_PASSWORD,
    });
    expect(success.status).toBe(204);
    const rotated = await fetchCsrf(server, { token: sessionCookieOf(success)!, ip: clientIp() });
    const statuses: number[] = [];
    for (let index = 0; index < 6; index++) {
      statuses.push((await change(rotated, wrong, clientIp())).status);
    }
    expect(statuses).toEqual([400, 400, 400, 400, 400, 429]);
    const limited = await change(rotated, {
      currentPassword: NEW_PASSWORD,
      newPassword: 'x'.repeat(20),
    });
    expect(limited.status).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();
    clock.advance(15 * 60 * 1000);
  });

  it('allows 20 attempts per 15 minutes from one address', async () => {
    const ip = '198.51.100.250';
    const statuses: number[] = [];
    for (let index = 0; index < 5; index++) {
      const user = await seedUser(app, { email: `address-limit-${index}@example.org` });
      const session = await signIn(server, user, clientIp());
      for (let attempt = 0; attempt < 5; attempt++) {
        const wrong = { currentPassword: 'a wrong current password', newPassword: NEW_PASSWORD };
        statuses.push((await change(session, wrong, ip)).status);
      }
    }
    expect(statuses.slice(0, 20)).toEqual(Array(20).fill(400));
    expect(statuses.slice(20)).toEqual(Array(5).fill(429));
    clock.advance(15 * 60 * 1000);
  });
});
