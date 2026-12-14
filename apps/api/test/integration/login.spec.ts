import { createHash } from 'node:crypto';
import { ErrorCode, type MeResponse } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PasswordHasher } from '../../src/auth/password/password-hasher.js';
import {
  type SeededUser,
  TestClock,
  auditEvents,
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

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const PEPPER_OLD = 'integration-test-old-pepper-0123456789abc';
const PEPPER_NEW = 'integration-test-new-pepper-0123456789abc';
const sha256 = (value: string) => createHash('sha256').update(value).digest();

let ipCounter = 0;
const clientIp = () => `203.0.113.${++ipCounter}`;

describe('sign-in, sign-out and the current user (ADR 0012)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let erika: SeededUser;
  let max: SeededUser;
  const clock = new TestClock(new Date('2026-12-08T08:00:00.000Z'));

  beforeAll(async () => {
    const config = testConfig(await createTestDatabase(), {
      pepper: { id: 2, value: PEPPER_NEW, previous: { id: 1, value: PEPPER_OLD } },
    });
    app = await createTestApp(config, [], { clock });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    erika = await seedUser(app, { email: 'erika@example.org', name: 'Erika Musterfrau' });
    max = await seedUser(app, { email: 'max@example.org', name: 'Max Mustermann' });
  });

  afterAll(async () => {
    await app.close();
  });

  const login = async (body: Record<string, unknown>, ip = clientIp()) => {
    const pre = await fetchCsrf(server, { ip });
    const response = await request(server)
      .post('/api/auth/login')
      .set(withSession(pre, ip))
      .send(body);
    return { pre, response };
  };

  const me = (token: string) =>
    request(server).get('/api/auth/me').set('Cookie', cookieHeader(token));

  /** How many failed sign-ins the audit log has for an address without an account. */
  const unknownAccounts = async () =>
    (await auditEvents(app, 'auth.signIn.failed')).filter(
      (event) => event.meta['reason'] === 'unknown_account' && event.target_id === null,
    ).length;

  describe('POST /api/auth/login', () => {
    it('signs in with a new session and invalidates the pre-session', async () => {
      const { pre, response } = await login({ email: erika.email, password: erika.password });
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ status: 'signedIn' });
      const token = sessionCookieOf(response);
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(token).not.toBe(pre.token);

      expect((await me(token!)).status).toBe(200);
      expect((await me(pre.token)).status).toBe(401);
      const old = await dataSource.query('SELECT 1 FROM user_session WHERE token_hash = $1', [
        sha256(pre.token),
      ]);
      expect(old).toEqual([]);
      const stale = await request(server)
        .post('/api/auth/login')
        .set(withSession(pre))
        .send({ email: erika.email, password: erika.password });
      expect(stale.status).toBe(403);
    });

    it('issues a new CSRF token with the new session', async () => {
      const { pre, response } = await login({ email: erika.email, password: erika.password });
      const signedIn = await fetchCsrf(server, { token: sessionCookieOf(response)! });
      expect(signedIn.csrfToken).not.toBe(pre.csrfToken);
    });

    it('sets the cookie with the absolute lifetime of 30 days', async () => {
      const { response } = await login({ email: erika.email, password: erika.password });
      const cookie = (response.headers['set-cookie'] as unknown as string[])[0]!;
      expect(cookie).toMatch(/^__Host-fintrack_session=[A-Za-z0-9_-]{43}; /);
      expect(cookie).toContain('; Path=/');
      expect(cookie).toContain('; HttpOnly');
      expect(cookie).toContain('; Secure');
      expect(cookie).toContain('; SameSite=Lax');
      const expires = new Date(/Expires=([^;]+)/.exec(cookie)![1]!);
      expect(expires.getTime()).toBe(Math.floor((clock.now().getTime() + 30 * DAY) / 1000) * 1000);
    });

    it('records the shortened user agent and the time of the password check with the session', async () => {
      const ip = clientIp();
      const pre = await fetchCsrf(server, { ip });
      const agent = `Mozilla/5.0 (X11; Linux x86_64)\t  ${'x'.repeat(300)}`;
      const response = await request(server)
        .post('/api/auth/login')
        .set({ ...withSession(pre, ip), 'User-Agent': agent })
        .send({ email: erika.email, password: erika.password });
      expect(response.status).toBe(200);
      const [session] = await dataSource.query(
        'SELECT user_agent, reauthenticated_at FROM user_session WHERE token_hash = $1',
        [sha256(sessionCookieOf(response)!)],
      );
      expect(session.user_agent).toBe(`Mozilla/5.0 (X11; Linux x86_64) ${'x'.repeat(168)}`);
      expect(session.reauthenticated_at).toEqual(clock.now());
      const [anonymous] = await dataSource.query(
        'SELECT user_agent FROM user_session WHERE token_hash = $1',
        [sha256((await fetchCsrf(server, { ip: clientIp() })).token)],
      );
      expect(anonymous).toEqual({ user_agent: null });
    });

    it('finds the account without regard to case, surrounding blanks or Unicode form', async () => {
      const { response } = await login({ email: '  ERIKA@example.ORG ', password: erika.password });
      expect(response.status).toBe(200);
      const composed = await seedUser(app, { email: 'josé@example.org' });
      const decomposed = await login({ email: 'josé@example.org', password: composed.password });
      expect(decomposed.response.status).toBe(200);
    });

    it('answers a wrong password and an unknown address with the identical body', async () => {
      const wrong = await login({ email: erika.email, password: 'not the right password' });
      const unknown = await login({ email: 'nobody@example.org', password: erika.password });
      expect(wrong.response.status).toBe(401);
      expect(unknown.response.status).toBe(401);
      expect(wrong.response.body).toEqual({
        type: 'about:blank',
        title: 'Unauthorized',
        status: 401,
        code: ErrorCode.INVALID_CREDENTIALS,
        params: {},
      });
      expect(unknown.response.text).toBe(wrong.response.text);
      expect(sessionCookieOf(wrong.response)).toBeUndefined();
    });

    it.each(['not-an-address', 'erika@example.org\u0000', '\u0000'])(
      'answers the malformed address %j like an unknown one',
      async (email) => {
        const unknown = await login({ email: 'nobody@example.org', password: erika.password });
        const before = await unknownAccounts();
        const verifyDummy = vi.spyOn(app.get(PasswordHasher), 'verifyDummy');
        const { response } = await login({ email, password: erika.password });
        expect(response.status).toBe(401);
        expect(response.text).toBe(unknown.response.text);
        // The same hashing work, so the time does not tell them apart either.
        expect(verifyDummy).toHaveBeenCalledOnce();
        verifyDummy.mockRestore();
        expect(await unknownAccounts()).toBe(before + 1);
      },
    );

    it('keeps the pre-session after a failed attempt, so the form can be sent again', async () => {
      const { pre } = await login({ email: erika.email, password: 'not the right password' });
      const retry = await request(server)
        .post('/api/auth/login')
        .set(withSession(pre))
        .send({ email: erika.email, password: erika.password });
      expect(retry.status).toBe(200);
    });

    it('accepts control characters in a password: it is only hashed', async () => {
      const user = await seedUser(app, {
        email: 'control@example.org',
        password: 'a pass\u0000word with a NUL',
      });
      const right = await login({ email: user.email, password: user.password });
      expect(right.response.status).toBe(200);
      const { response } = await login({ email: user.email, password: 'a pass' });
      expect(response.status).toBe(401);
    });

    it('rehashes a hash of the previous pepper with the current one', async () => {
      const old = new PasswordHasher({ id: 1, value: PEPPER_OLD, previous: null });
      const password = 'an old password from before the rotation';
      const stored = await old.hash(password);
      const user = await seedUser(app, {
        email: 'rotated@example.org',
        hash: stored.hash,
        pepperId: 1,
      });
      const { response } = await login({ email: user.email, password });
      expect(response.status).toBe(200);
      const [row] = await dataSource.query(
        'SELECT password_hash, password_pepper_id FROM app_user WHERE id = $1',
        [user.id],
      );
      expect(row.password_pepper_id).toBe(2);
      expect(row.password_hash).not.toBe(stored.hash);
      const again = await login({ email: user.email, password });
      expect(again.response.status).toBe(200);
    });

    it('refuses a hash of an unknown pepper with the same answer', async () => {
      const lost = new PasswordHasher({ id: 9, value: 'x'.repeat(40), previous: null });
      const password = 'a password whose pepper was lost';
      const stored = await lost.hash(password);
      const user = await seedUser(app, {
        email: 'lost@example.org',
        hash: stored.hash,
        pepperId: 9,
      });
      const { response } = await login({ email: user.email, password });
      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: ErrorCode.INVALID_CREDENTIALS });
    });

    it.each([
      [{ email: 'erika@example.org' }, 'password'],
      [{ password: 'something long enough' }, 'email'],
      [{ email: 'erika@example.org', password: 'x'.repeat(513) }, 'password'],
      [{ email: 'erika@example.org', password: 'p', remember: true }, 'remember'],
    ])('rejects the malformed body %j', async (body, field) => {
      const { response } = await login(body);
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: ErrorCode.VALIDATION_FAILED });
      expect(Object.keys(response.body.errors)).toContain(field);
    });

    it('needs the CSRF token and the app origin', async () => {
      const pre = await fetchCsrf(server, { ip: clientIp() });
      const body = { email: erika.email, password: erika.password };
      const noToken = await request(server)
        .post('/api/auth/login')
        .set({ ...withSession(pre), 'X-CSRF-Token': '' })
        .send(body);
      expect(noToken.status).toBe(403);
      const foreign = await request(server)
        .post('/api/auth/login')
        .set({ ...withSession(pre), Origin: 'https://evil.example' })
        .send(body);
      expect(foreign.status).toBe(403);
    });
  });

  describe('POST /api/auth/logout', () => {
    it('deletes the session, clears the cookie and the browser cache', async () => {
      const session = await signIn(server, erika, clientIp());
      const response = await request(server).post('/api/auth/logout').set(withSession(session));
      expect(response.status).toBe(204);
      expect(response.headers['clear-site-data']).toBe('"cache"');
      const cookie = (response.headers['set-cookie'] as unknown as string[])[0]!;
      expect(cookie).toMatch(/^__Host-fintrack_session=; /);
      expect(cookie).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
      expect(cookie).toContain('; Secure');
      expect((await me(session.token)).status).toBe(401);
      const rows = await dataSource.query('SELECT 1 FROM user_session WHERE token_hash = $1', [
        sha256(session.token),
      ]);
      expect(rows).toEqual([]);
    });

    it('needs a signed-in session (401) and its CSRF token (403)', async () => {
      const pre = await fetchCsrf(server, { ip: clientIp() });
      const anonymous = await request(server).post('/api/auth/logout').set(withSession(pre));
      expect(anonymous.status).toBe(401);
      expect(anonymous.body).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });

      const session = await signIn(server, erika, clientIp());
      const noToken = await request(server)
        .post('/api/auth/logout')
        .set({ ...withSession(session), 'X-CSRF-Token': pre.csrfToken });
      expect(noToken.status).toBe(403);
      expect((await me(session.token)).status).toBe(200);
    });
  });

  describe('GET /api/auth/me', () => {
    it('answers 401 without a signed-in session', async () => {
      const response = await request(server).get('/api/auth/me');
      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
    });

    it('shows each user only their own data and households', async () => {
      const erikaSession = await signIn(server, erika, clientIp());
      const maxSession = await signIn(server, max, clientIp());
      const erikaMe = (await me(erikaSession.token)).body as MeResponse;
      const maxMe = (await me(maxSession.token)).body as MeResponse;
      expect(erikaMe.user).toMatchObject({
        id: erika.id,
        email: erika.email,
        isInstanceAdmin: false,
      });
      expect(erikaMe.households.map((household) => household.id)).toEqual([erika.householdId]);
      expect(erikaMe.activeHouseholdId).toBe(erika.householdId);
      expect(maxMe.user.id).toBe(max.id);
      expect(maxMe.households.map((household) => household.id)).toEqual([max.householdId]);
      expect(JSON.stringify(maxMe)).not.toContain(erika.householdId);
    });

    it('never contains the password hash or internal session data', async () => {
      const session = await signIn(server, erika, clientIp());
      const response = await me(session.token);
      expect(response.text).not.toMatch(/argon2|passwordHash|tokenHash|pepper/i);
      expect(response.text).not.toContain(session.token);
      expect(response.text).not.toContain(session.csrfToken);
    });
  });

  describe('session lifetime', () => {
    it('ends a session after 14 days without a request', async () => {
      const session = await signIn(server, erika, clientIp());
      clock.advance(14 * DAY - MINUTE);
      expect((await me(session.token)).status).toBe(200);
      clock.advance(14 * DAY - MINUTE);
      expect((await me(session.token)).status).toBe(200);
      clock.advance(14 * DAY);
      expect((await me(session.token)).status).toBe(401);
    });

    it('ends a session 30 days after sign-in, however active it is', async () => {
      const session = await signIn(server, erika, clientIp());
      for (let day = 0; day < 29; day += 7) {
        clock.advance(7 * DAY);
        if (day + 7 < 30) expect((await me(session.token)).status).toBe(200);
      }
      clock.advance(2 * DAY);
      expect((await me(session.token)).status).toBe(401);
    });

    it('writes last_seen_at at most once a minute', async () => {
      const session = await signIn(server, erika, clientIp());
      const lastSeen = async () =>
        (
          await dataSource.query('SELECT last_seen_at FROM user_session WHERE token_hash = $1', [
            sha256(session.token),
          ])
        )[0].last_seen_at as Date;
      const start = await lastSeen();
      clock.advance(30 * 1000);
      await me(session.token);
      expect(await lastSeen()).toEqual(start);
      clock.advance(30 * 1000);
      await me(session.token);
      expect(await lastSeen()).toEqual(clock.now());
    });
  });
});
