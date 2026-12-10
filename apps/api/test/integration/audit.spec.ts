import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PasswordHasher } from '../../src/auth/password/password-hasher.js';
import { PasswordResetLinks } from '../../src/auth/password/password-reset-links.js';
import { SecurityCleanup } from '../../src/auth/session/security-cleanup.js';
import { AppInvitationService } from '../../src/invitations/app-invitation.service.js';
import {
  type BrowserSession,
  TestClock,
  captureLogs,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedUser,
  sessionCookieOf,
  testConfig,
  withSession,
} from './support.js';

const PEPPER_OLD = 'integration-test-old-pepper-0123456789abc';
const PEPPER_NEW = 'integration-test-new-pepper-0123456789abc';
const ADMIN = {
  name: 'Erika Musterfrau',
  email: 'erika.admin@example.org',
  password: 'ein langer Satz als Passwort',
  language: 'de',
};
const WRONG = 'certainly not the password';
const SIGNUP = {
  name: 'Lena Beispiel',
  email: 'lena.invited@example.org',
  password: 'die Einladung wurde angenommen',
  language: 'de',
};
const RESET_PASSWORD = 'a password set with a reset link';
const CHANGED_PASSWORD = 'a password changed in the profile';

interface AuditRow {
  id: string;
  occurred_at: Date;
  actor_user_id: string | null;
  household_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  meta: Record<string, unknown>;
}

describe('audit log and secrets (ADR 0012, ADR 0019)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  const clock = new TestClock(new Date('2026-12-08T12:00:00.000Z'));

  /** Everything the flow below must never show outside the request that carried it. */
  const secrets: string[] = [
    ADMIN.password,
    WRONG,
    SIGNUP.password,
    RESET_PASSWORD,
    CHANGED_PASSWORD,
  ];
  /** Personal data that may appear in the response that belongs to it, but never in the audit log or a log line. */
  const addresses: string[] = [ADMIN.email, SIGNUP.email];
  const bodies: string[] = [];
  let logs = '';
  let adminId: string;
  let rotatedId: string;
  let lostId: string;
  let invitationId: string;
  let signUpId: string;

  const audit = async (): Promise<AuditRow[]> =>
    // Events of one request share their time; the action orders them.
    dataSource.query('SELECT * FROM audit_event ORDER BY occurred_at, action, id');

  const remember = (session: BrowserSession) => {
    secrets.push(session.token, session.csrfToken);
    return session;
  };

  const login = async (email: string, password: string, ip: string) => {
    const pre = remember(await fetchCsrf(server, { ip }));
    const response = await request(server)
      .post('/api/auth/login')
      .set(withSession(pre, ip))
      .send({ email, password });
    bodies.push(response.text);
    return response;
  };

  beforeAll(async () => {
    const config = testConfig(await createTestDatabase(), {
      logLevel: 'verbose',
      pepper: { id: 2, value: PEPPER_NEW, previous: { id: 1, value: PEPPER_OLD } },
    });
    app = await createTestApp(config, [], { clock });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);

    const rotatedPassword = 'an old password from before the rotation';
    const lostPassword = 'a password whose pepper was lost';
    secrets.push(rotatedPassword, lostPassword);
    addresses.push('rotated@example.org', 'lost@example.org', 'nobody@example.org');

    logs = await captureLogs(async () => {
      // Setup by the admin.
      const pre = remember(await fetchCsrf(server, { ip: '192.0.2.10' }));
      const setup = await request(server)
        .post('/api/setup')
        .set(withSession(pre, '192.0.2.10'))
        .send(ADMIN);
      expect(setup.status).toBe(204);
      bodies.push(setup.text);
      const adminSession = remember(
        await fetchCsrf(server, { token: sessionCookieOf(setup)!, ip: '192.0.2.10' }),
      );
      adminId = ((await dataSource.query('SELECT id FROM app_user')) as { id: string }[])[0]!.id;
      const me = await request(server).get('/api/auth/me').set(withSession(adminSession));
      expect(me.status).toBe(200);

      // Sign-out.
      clock.advance(1000);
      const logout = await request(server)
        .post('/api/auth/logout')
        .set(withSession(adminSession, '192.0.2.10'));
      expect(logout.status).toBe(204);
      bodies.push(logout.text);

      // Failed and successful sign-ins.
      clock.advance(1000);
      expect((await login(ADMIN.email, WRONG, '192.0.2.11')).status).toBe(401);
      clock.advance(1000);
      expect((await login('nobody@example.org', WRONG, '192.0.2.12')).status).toBe(401);
      clock.advance(1000);
      const lostStored = await new PasswordHasher({
        id: 9,
        value: 'x'.repeat(40),
        previous: null,
      }).hash(lostPassword);
      secrets.push(lostStored.hash);
      lostId = (
        await seedUser(app, {
          email: 'lost@example.org',
          hash: lostStored.hash,
          pepperId: 9,
        })
      ).id;
      expect((await login('lost@example.org', lostPassword, '192.0.2.13')).status).toBe(401);
      clock.advance(1000);
      const signedIn = await login(ADMIN.email, ADMIN.password, '192.0.2.14');
      expect(signedIn.status).toBe(204);
      secrets.push(sessionCookieOf(signedIn)!);

      // A hash of the previous pepper is replaced.
      clock.advance(1000);
      const rotatedStored = await new PasswordHasher({
        id: 1,
        value: PEPPER_OLD,
        previous: null,
      }).hash(rotatedPassword);
      secrets.push(rotatedStored.hash);
      rotatedId = (
        await seedUser(app, {
          email: 'rotated@example.org',
          hash: rotatedStored.hash,
          pepperId: 1,
        })
      ).id;
      const rotated = await login('rotated@example.org', rotatedPassword, '192.0.2.15');
      expect(rotated.status).toBe(204);
      secrets.push(sessionCookieOf(rotated)!);

      // A rate limit is exceeded: recorded once per window, not for every refused request.
      clock.advance(1000);
      for (let index = 0; index < 7; index++) {
        clock.advance(1000);
        await login('nobody@example.org', WRONG, '192.0.2.100');
      }

      // Sign-up with an app invitation bound to the address.
      clock.advance(1000);
      const invitation = await app
        .get(AppInvitationService)
        .create({ email: SIGNUP.email, origin: 'cli' });
      const invitationToken = invitation.link.split('#token=')[1]!;
      secrets.push(invitationToken);
      invitationId = invitation.id;
      clock.advance(1000);
      const visitor = remember(await fetchCsrf(server, { ip: '192.0.2.20' }));
      const preview = await request(server)
        .post('/api/invitations/preview')
        .set(withSession(visitor, '192.0.2.20'))
        .send({ token: invitationToken });
      expect(preview.status).toBe(200);
      bodies.push(preview.text);
      clock.advance(1000);
      const signUp = await request(server)
        .post('/api/auth/register')
        .set(withSession(visitor, '192.0.2.20'))
        .send({ ...SIGNUP, invitationToken });
      expect(signUp.status).toBe(204);
      bodies.push(signUp.text);
      secrets.push(sessionCookieOf(signUp)!);
      signUpId = (
        (await dataSource.query('SELECT id FROM app_user WHERE email = $1', [SIGNUP.email])) as {
          id: string;
        }[]
      )[0]!.id;

      // A reset link (as the CLI creates it) and its use.
      clock.advance(1000);
      const resetLink = await app
        .get(PasswordResetLinks)
        .create({ userId: signUpId, origin: 'cli' });
      const resetToken = resetLink.link.split('#token=')[1]!;
      secrets.push(resetToken);
      clock.advance(1000);
      const resetVisitor = remember(await fetchCsrf(server, { ip: '192.0.2.21' }));
      const reset = await request(server)
        .post('/api/auth/password/reset')
        .set(withSession(resetVisitor, '192.0.2.21'))
        .send({ token: resetToken, password: RESET_PASSWORD });
      expect(reset.status).toBe(204);
      bodies.push(reset.text);

      /** Signs in as the invited user and returns the session with its CSRF token. */
      const signInInvited = async (password: string, ip: string) => {
        const response = await login(SIGNUP.email, password, ip);
        expect(response.status).toBe(204);
        return remember(await fetchCsrf(server, { token: sessionCookieOf(response)!, ip }));
      };

      // Password change: a wrong current password, then the change from one of two sessions.
      clock.advance(1000);
      const profile = await signInInvited(RESET_PASSWORD, '192.0.2.22');
      clock.advance(1000);
      await signInInvited(RESET_PASSWORD, '192.0.2.23');
      clock.advance(1000);
      const refused = await request(server)
        .put('/api/auth/password')
        .set(withSession(profile, '192.0.2.22'))
        .send({ currentPassword: WRONG, newPassword: CHANGED_PASSWORD });
      expect(refused.status).toBe(400);
      bodies.push(refused.text);
      clock.advance(1000);
      const changed = await request(server)
        .put('/api/auth/password')
        .set(withSession(profile, '192.0.2.22'))
        .send({ currentPassword: RESET_PASSWORD, newPassword: CHANGED_PASSWORD });
      expect(changed.status).toBe(204);
      bodies.push(changed.text);
      const rotatedProfile = remember(
        await fetchCsrf(server, { token: sessionCookieOf(changed)!, ip: '192.0.2.22' }),
      );

      // Sessions ended from the list: one by its public id, then every other one.
      clock.advance(1000);
      await signInInvited(CHANGED_PASSWORD, '192.0.2.24');
      clock.advance(1000);
      const listed = await request(server)
        .get('/api/me/sessions')
        .set(withSession(rotatedProfile, '192.0.2.22'));
      expect(listed.status).toBe(200);
      bodies.push(listed.text);
      const other = (listed.body as { publicId: string; current: boolean }[]).find(
        (entry) => !entry.current,
      )!;
      const ended = await request(server)
        .delete(`/api/me/sessions/${other.publicId}`)
        .set(withSession(rotatedProfile, '192.0.2.22'));
      expect(ended.status).toBe(204);
      clock.advance(1000);
      await signInInvited(CHANGED_PASSWORD, '192.0.2.25');
      clock.advance(1000);
      const endedOthers = await request(server)
        .delete('/api/me/sessions')
        .set(withSession(rotatedProfile, '192.0.2.22'));
      expect(endedOthers.status).toBe(204);
    });

    const hashes = (await dataSource.query('SELECT password_hash FROM app_user')) as {
      password_hash: string;
    }[];
    secrets.push(...hashes.map((row) => row.password_hash));
  });

  afterAll(async () => {
    await app.close();
  });

  it('records the security events with actor, target and address', async () => {
    const rows = await audit();
    const events = rows.map(({ action, actor_user_id, target_type, target_id, meta }) => ({
      action,
      actor_user_id,
      target_type,
      target_id,
      meta,
    }));
    expect(events).toEqual([
      {
        action: 'auth.signIn.succeeded',
        actor_user_id: adminId,
        target_type: null,
        target_id: null,
        meta: { ip: '192.0.2.10' },
      },
      {
        action: 'setup.completed',
        actor_user_id: adminId,
        target_type: null,
        target_id: null,
        meta: { ip: '192.0.2.10' },
      },
      {
        action: 'auth.signOut',
        actor_user_id: adminId,
        target_type: null,
        target_id: null,
        meta: { ip: '192.0.2.10' },
      },
      {
        action: 'auth.signIn.failed',
        actor_user_id: null,
        target_type: 'app_user',
        target_id: adminId,
        meta: { reason: 'wrong_password', ip: '192.0.2.11' },
      },
      {
        action: 'auth.signIn.failed',
        actor_user_id: null,
        target_type: null,
        target_id: null,
        meta: { reason: 'unknown_account', ip: '192.0.2.12' },
      },
      {
        action: 'auth.signIn.failed',
        actor_user_id: null,
        target_type: 'app_user',
        target_id: lostId,
        meta: { reason: 'unknown_pepper', ip: '192.0.2.13' },
      },
      {
        action: 'auth.signIn.succeeded',
        actor_user_id: adminId,
        target_type: null,
        target_id: null,
        meta: { ip: '192.0.2.14' },
      },
      {
        action: 'auth.password.rehashed',
        actor_user_id: rotatedId,
        target_type: 'app_user',
        target_id: rotatedId,
        meta: { reason: 'pepper' },
      },
      {
        action: 'auth.signIn.succeeded',
        actor_user_id: rotatedId,
        target_type: null,
        target_id: null,
        meta: { ip: '192.0.2.15' },
      },
      // Five attempts from one address fail, the sixth exceeds the minute of that address.
      ...[1, 2, 3, 4, 5].map(() => ({
        action: 'auth.signIn.failed',
        actor_user_id: null,
        target_type: null,
        target_id: null,
        meta: { reason: 'unknown_account', ip: '192.0.2.100' },
      })),
      {
        action: 'rateLimit.exceeded',
        actor_user_id: null,
        target_type: null,
        target_id: null,
        meta: { limiter: 'signIn.accountIp.1m', ip: '192.0.2.100' },
      },
      {
        action: 'invitation.app.created',
        actor_user_id: null,
        target_type: 'app_invitation',
        target_id: invitationId,
        meta: { origin: 'cli', boundToEmail: true },
      },
      {
        action: 'auth.signIn.succeeded',
        actor_user_id: signUpId,
        target_type: null,
        target_id: null,
        meta: { ip: '192.0.2.20' },
      },
      {
        action: 'auth.signUp',
        actor_user_id: signUpId,
        target_type: 'app_invitation',
        target_id: invitationId,
        meta: { ip: '192.0.2.20', via: 'appInvitation' },
      },
      {
        action: 'auth.password.resetLinkCreated',
        actor_user_id: null,
        target_type: 'app_user',
        target_id: signUpId,
        meta: { origin: 'cli' },
      },
      {
        action: 'auth.password.reset',
        actor_user_id: signUpId,
        target_type: 'app_user',
        target_id: signUpId,
        meta: { ip: '192.0.2.21', origin: 'cli', endedSessions: 1 },
      },
      ...['192.0.2.22', '192.0.2.23'].map((ip) => ({
        action: 'auth.signIn.succeeded',
        actor_user_id: signUpId,
        target_type: null,
        target_id: null,
        meta: { ip },
      })),
      {
        action: 'auth.password.changeFailed',
        actor_user_id: signUpId,
        target_type: 'app_user',
        target_id: signUpId,
        meta: { ip: '192.0.2.22' },
      },
      {
        action: 'auth.password.changed',
        actor_user_id: signUpId,
        target_type: 'app_user',
        target_id: signUpId,
        meta: { ip: '192.0.2.22', endedSessions: 1 },
      },
      {
        action: 'auth.signIn.succeeded',
        actor_user_id: signUpId,
        target_type: null,
        target_id: null,
        meta: { ip: '192.0.2.24' },
      },
      {
        action: 'auth.session.ended',
        actor_user_id: signUpId,
        target_type: 'user_session',
        target_id: expect.any(String),
        meta: { ip: '192.0.2.22', current: false },
      },
      {
        action: 'auth.signIn.succeeded',
        actor_user_id: signUpId,
        target_type: null,
        target_id: null,
        meta: { ip: '192.0.2.25' },
      },
      {
        action: 'auth.session.endedOthers',
        actor_user_id: signUpId,
        target_type: null,
        target_id: null,
        meta: { ip: '192.0.2.22', endedSessions: 1 },
      },
    ]);
  });

  it('gives every event a UUID v7 and the time of the clock', async () => {
    const rows = await audit();
    for (const row of rows) {
      expect(row.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab]/);
      expect(row.occurred_at.getTime()).toBeGreaterThanOrEqual(
        new Date('2026-12-08T12:00:00.000Z').getTime(),
      );
      expect(row.occurred_at.getTime()).toBeLessThanOrEqual(clock.now().getTime());
      expect(row.household_id).toBeNull();
    }
  });

  it('keeps passwords, hashes, tokens and e-mail addresses out of the audit log', async () => {
    const dump = JSON.stringify(await audit());
    for (const value of [...secrets, ...addresses]) expect(dump).not.toContain(value);
    expect(dump).not.toMatch(/argon2|@example\.org/i);
  });

  it('never writes a password, hash, token or e-mail address to the log', () => {
    expect(logs.length).toBeGreaterThan(0);
    for (const value of [...secrets, ...addresses]) expect(logs).not.toContain(value);
    expect(logs).not.toMatch(/argon2|@example\.org/i);
  });

  it('never answers with a password, hash or token', () => {
    const dump = bodies.join('\n');
    for (const value of secrets) expect(dump).not.toContain(value);
    expect(dump).not.toMatch(/argon2/i);
  });

  it('deletes audit events past the retention of 180 days in the periodic clean-up, and only those', async () => {
    const DAY = 24 * 60 * 60 * 1000;
    const at = (daysAgo: number) => new Date(clock.now().getTime() - daysAgo * DAY);
    const insert = async (id: string, occurredAt: Date) =>
      dataSource.query(
        `INSERT INTO audit_event (id, occurred_at, action, meta)
         VALUES ($1, $2, 'auth.signIn.failed', '{"ip":"192.0.2.1"}')`,
        [id, occurredAt],
      );
    const expired = '00000000-0000-4000-8000-000000000181';
    const kept = '00000000-0000-4000-8000-000000000179';
    await insert(expired, at(181));
    await insert(kept, at(179));
    const before = (await audit()).length;

    await app.get(SecurityCleanup).run();

    const ids = (await audit()).map((row) => row.id);
    expect(ids).not.toContain(expired);
    expect(ids).toContain(kept);
    expect(ids).toHaveLength(before - 1);
  });
});
