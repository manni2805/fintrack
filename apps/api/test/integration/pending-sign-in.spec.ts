import { randomBytes, randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request } from 'express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PasswordResetLinks } from '../../src/auth/password/password-reset-links.js';
import { type PendingPurpose, SessionService } from '../../src/auth/session/session.service.js';
import {
  type SeededUser,
  TestClock,
  auditEvents,
  cookieHeader,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedUser,
  signIn,
  testConfig,
  withSession,
} from './support.js';

const MINUTE = 60 * 1000;
let ipCounter = 0;
const clientIp = () => `192.0.2.${++ipCounter}`;

/** Between the right password and the second factor the browser is still signed out (ADR 0024). */
describe('pending sign-in', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let sessions: SessionService;
  const clock = new TestClock(new Date('2026-12-14T09:00:00.000Z'));

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    sessions = app.get(SessionService);
  });

  afterAll(async () => {
    await app.close();
  });

  const startPending = (user: SeededUser, purpose: PendingPurpose = 'verify') =>
    dataSource.transaction((manager) =>
      sessions.startPending({ userId: user.id, purpose }, manager),
    );

  /** What the MFA endpoints read; a fresh request object, so nothing is cached. */
  const pendingOf = (token: string, purpose: PendingPurpose) =>
    sessions.pendingSignIn({ headers: { cookie: cookieHeader(token) } } as Request, purpose);

  it('is signed out for every normal endpoint', async () => {
    const user = await seedUser(app, { email: 'pending@example.org' });
    const { token } = await startPending(user);
    const session = await fetchCsrf(server, { token });
    expect(session.token).toBe(token);
    const calls = [
      request(server).get('/api/auth/me'),
      request(server).get('/api/me/preferences'),
      request(server).get('/api/me/sessions'),
      request(server).get('/api/households'),
      request(server).get(`/api/households/${user.householdId}`),
      request(server).patch('/api/me').send({ name: 'Mallory' }),
      request(server).post('/api/households').send({ name: 'Wir zwei' }),
      request(server).post('/api/auth/logout'),
      request(server)
        .put('/api/auth/password')
        .send({ currentPassword: user.password, newPassword: 'a fresh and rather long one' }),
    ];
    for (const call of calls) {
      const response = await call.set(withSession(session));
      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
    }
  });

  it('is read only for the purpose it was started for', async () => {
    const user = await seedUser(app, { email: 'purpose@example.org' });
    const verify = await startPending(user, 'verify');
    expect(await pendingOf(verify.token, 'verify')).toEqual({
      sessionId: verify.id,
      userId: user.id,
    });
    expect(await pendingOf(verify.token, 'enrol')).toBeNull();
    const enrol = await startPending(user, 'enrol');
    expect(await pendingOf(enrol.token, 'enrol')).toMatchObject({ userId: user.id });
    expect(await pendingOf(enrol.token, 'verify')).toBeNull();
    const signedIn = await signIn(server, user, clientIp());
    expect(await pendingOf(signedIn.token, 'verify')).toBeNull();
    const anonymous = await fetchCsrf(server, { ip: clientIp() });
    expect(await pendingOf(anonymous.token, 'verify')).toBeNull();
  });

  it('ends 10 minutes after the password, however active it is', async () => {
    const user = await seedUser(app, { email: 'ten-minutes@example.org' });
    const { token, absoluteExpiresAt } = await startPending(user);
    expect(absoluteExpiresAt).toEqual(new Date(clock.now().getTime() + 10 * MINUTE));
    clock.advance(5 * MINUTE);
    expect(await pendingOf(token, 'verify')).not.toBeNull();
    clock.advance(5 * MINUTE - 1);
    expect(await pendingOf(token, 'verify')).not.toBeNull();
    clock.advance(1);
    expect(await pendingOf(token, 'verify')).toBeNull();
  });

  it('allows 5 attempts, also when they arrive at once', async () => {
    const user = await seedUser(app, { email: 'attempts@example.org' });
    const { id } = await startPending(user);
    const claims = await Promise.all(
      Array.from({ length: 8 }, () => sessions.claimPendingAttempt(id)),
    );
    expect(claims.filter((left) => left !== null).sort()).toEqual([0, 1, 2, 3, 4]);
    expect(claims.filter((left) => left === null)).toHaveLength(3);
  });

  it('is not shown in the session list and not counted as a session', async () => {
    const user = await seedUser(app, { email: 'not-listed@example.org' });
    const session = await signIn(server, user, clientIp());
    await startPending(user);
    const list = await request(server)
      .get('/api/me/sessions')
      .set('Cookie', cookieHeader(session.token));
    expect(list.body).toHaveLength(1);
  });

  describe('ends with', () => {
    let victim: SeededUser;
    let bystanderToken: string;
    let token: string;

    const prepare = async (email: string) => {
      victim = await seedUser(app, { email });
      const bystander = await seedUser(app, { email: `bystander-${email}` });
      token = (await startPending(victim)).token;
      bystanderToken = (await startPending(bystander)).token;
    };

    const expectEnded = async () => {
      expect(await pendingOf(token, 'verify')).toBeNull();
      expect(await pendingOf(bystanderToken, 'verify')).not.toBeNull();
    };

    it('a password reset', async () => {
      await prepare('ends-reset@example.org');
      const { link } = await app
        .get(PasswordResetLinks)
        .create({ userId: victim.id, origin: 'cli' });
      const response = await request(server)
        .post('/api/auth/password/reset')
        .set(withSession(await fetchCsrf(server, { ip: clientIp() })))
        .send({ token: link.split('#token=')[1], password: 'a brand new long passphrase' });
      expect(response.status).toBe(204);
      await expectEnded();
      // A pending sign-in is no session of the user, so the audit log does not count it as one.
      const events = await auditEvents(app, 'auth.password.reset');
      expect(events.at(-1)?.meta).toMatchObject({ endedSessions: 0 });
    });

    it('a password change', async () => {
      await prepare('ends-change@example.org');
      const session = await signIn(server, victim, clientIp());
      const response = await request(server)
        .put('/api/auth/password')
        .set(withSession(session))
        .send({ currentPassword: victim.password, newPassword: 'a brand new long passphrase' });
      expect(response.status).toBe(204);
      await expectEnded();
    });

    it('"sign out everywhere else"', async () => {
      await prepare('ends-everywhere@example.org');
      const session = await signIn(server, victim, clientIp());
      const response = await request(server).delete('/api/me/sessions').set(withSession(session));
      expect(response.status).toBe(204);
      await expectEnded();
    });

    it('the account', async () => {
      await prepare('ends-account@example.org');
      await dataSource.query('DELETE FROM app_user WHERE id = $1', [victim.id]);
      await expectEnded();
    });
  });

  it('is kept apart from a signed-in session by the database', async () => {
    const user = await seedUser(app, { email: 'constraints@example.org' });
    const insert = (fields: Record<string, unknown>) => {
      const row: Record<string, unknown> = {
        id: randomUUID(),
        public_id: randomUUID(),
        token_hash: randomBytes(32),
        csrf_token_hash: randomBytes(32),
        created_at: clock.now(),
        last_seen_at: clock.now(),
        idle_expires_at: clock.now(),
        absolute_expires_at: clock.now(),
        ...fields,
      };
      const names = Object.keys(row);
      return dataSource.query(
        `INSERT INTO user_session (${names.join(', ')})
         VALUES (${names.map((_, index) => `$${index + 1}`).join(', ')})`,
        Object.values(row),
      );
    };
    const pending = { pending_user_id: user.id, pending_purpose: 'verify' };
    await expect(insert(pending)).resolves.toBeDefined();
    await expect(insert({ ...pending, user_id: user.id, auth_method: 'password' })).rejects.toThrow(
      /ck_user_session_signed_in_or_pending/,
    );
    await expect(insert({ pending_user_id: user.id })).rejects.toThrow(
      /ck_user_session_pending_complete/,
    );
    await expect(insert({ pending_purpose: 'enrol' })).rejects.toThrow(
      /ck_user_session_pending_complete/,
    );
    await expect(insert({ ...pending, pending_purpose: 'anything' })).rejects.toThrow(
      /ck_user_session_pending_purpose/,
    );
  });
});
