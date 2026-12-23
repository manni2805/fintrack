import { createHash } from 'node:crypto';
import { ErrorCode, type MeResponse, type RegistrationMode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  TestClock,
  cookieHeader,
  createAppInvitation,
  BLANK_OR_INVISIBLE_EMAILS,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedUser,
  sessionCookieOf,
  testConfig,
  withSession,
} from './support.js';

const DAY = 24 * 60 * 60 * 1000;
const sha256 = (value: string) => createHash('sha256').update(value).digest();
const FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:150.0) Gecko/20100101 Firefox/150.0';

let ipCounter = 0;
const clientIp = () => `198.51.100.${++ipCounter}`;

const person = (email: string) => ({
  name: 'Lena Beispiel',
  email,
  password: 'ein langer Satz als Passwort',
  language: 'en',
});

describe('sign-up and app invitations (ADR 0010)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  const clock = new TestClock(new Date('2026-12-10T08:00:00.000Z'));

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    await seedUser(app, { email: 'admin@example.org' });
  });

  afterAll(async () => {
    await app.close();
  });

  const setMode = (mode: RegistrationMode) =>
    dataSource.query('UPDATE instance_settings SET registration_mode = $1', [mode]);

  const register = async (body: Record<string, unknown>, ip = clientIp()) => {
    const pre = await fetchCsrf(server, { ip });
    const response = await request(server)
      .post('/api/auth/register')
      .set({ ...withSession(pre, ip), 'User-Agent': FIREFOX })
      .send(body);
    return { pre, response };
  };

  const preview = async (token: unknown, ip = clientIp()) => {
    const pre = await fetchCsrf(server, { ip });
    return request(server)
      .post('/api/invitations/preview')
      .set(withSession(pre, ip))
      .send({ token });
  };

  const userCount = async (email: string) =>
    (
      (await dataSource.query(
        'SELECT count(*)::int AS count FROM app_user WHERE email = CAST($1 AS citext)',
        [email],
      )) as { count: number }[]
    )[0]!.count;

  const invitationRow = async (id: string) =>
    (
      (await dataSource.query('SELECT accepted_by, accepted_at FROM app_invitation WHERE id = $1', [
        id,
      ])) as { accepted_by: string | null; accepted_at: Date | null }[]
    )[0]!;

  describe('in open mode', () => {
    beforeEach(async () => {
      await setMode('open');
    });

    it('creates the account with its private household and signs it in with a new session', async () => {
      const { pre, response } = await register(person('  Lena@Example.org '));
      expect(response.status).toBe(200);
      const token = sessionCookieOf(response);
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(token).not.toBe(pre.token);
      expect(
        (await request(server).get('/api/auth/me').set('Cookie', cookieHeader(pre.token))).status,
      ).toBe(401);

      const me = await request(server).get('/api/auth/me').set('Cookie', cookieHeader(token!));
      expect(me.status).toBe(200);
      const body = me.body as MeResponse;
      expect(body).toEqual({
        user: {
          id: expect.any(String),
          name: 'Lena Beispiel',
          email: 'Lena@Example.org',
          isInstanceAdmin: false,
        },
        preferences: { theme: 'system', accent: 'petrol', palette: 'standard', language: 'en' },
        households: [
          {
            id: expect.any(String),
            name: null,
            isPrivate: true,
            role: 'admin',
            canEdit: true,
            timeZone: 'Europe/Berlin',
          },
        ],
        activeHouseholdId: body.households[0]?.id,
        activeMembership: {
          householdId: body.households[0]?.id,
          isPrivate: true,
          role: 'admin',
          canEdit: true,
          shareGoals: true,
          shareRates: true,
          shareBalances: true,
          shareExemption: true,
        },
      });
      expect(body.user.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
      // The own person for the tax exemption (E2), without a name of its own.
      expect(
        await dataSource.query(
          'SELECT household_id, display_name, created_by, created_at FROM person WHERE user_id = $1',
          [body.user.id],
        ),
      ).toEqual([
        {
          household_id: body.households[0]?.id,
          display_name: null,
          created_by: body.user.id,
          created_at: clock.now(),
        },
      ]);

      const [session] = await dataSource.query(
        'SELECT user_agent, reauthenticated_at FROM user_session WHERE token_hash = $1',
        [sha256(token!)],
      );
      expect(session).toEqual({ user_agent: FIREFOX, reauthenticated_at: clock.now() });

      const events = await dataSource.query(
        `SELECT action, actor_user_id, target_type, target_id, meta FROM audit_event
          WHERE actor_user_id = $1 ORDER BY action`,
        [body.user.id],
      );
      expect(events).toEqual([
        {
          action: 'auth.signIn.succeeded',
          actor_user_id: body.user.id,
          target_type: null,
          target_id: null,
          meta: { ip: expect.any(String) },
        },
        {
          action: 'auth.signUp',
          actor_user_id: body.user.id,
          target_type: null,
          target_id: null,
          meta: { ip: expect.any(String), via: 'open' },
        },
      ]);
    });

    it('answers 409 EMAIL_TAKEN for an address that has an account, in any case or Unicode form', async () => {
      await register(person('taken@example.org'));
      const { response } = await register(person(' TAKEN@example.ORG'));
      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        code: ErrorCode.EMAIL_TAKEN,
        params: {},
      });
      expect(sessionCookieOf(response)).toBeUndefined();
      expect(await userCount('taken@example.org')).toBe(1);
    });

    it.each<[object, string, string, object]>([
      [{ password: 'zu kurz' }, 'password', 'PASSWORD_TOO_SHORT', { min: 12 }],
      [{ password: 'x'.repeat(129) }, 'password', 'PASSWORD_TOO_LONG', { max: 128 }],
      [{ password: 'PasswordPassword' }, 'password', 'PASSWORD_TOO_COMMON', {}],
      [{ email: 'not-an-address' }, 'email', 'IS_EMAIL', {}],
      [{ email: 'er\u0000ika@example.org' }, 'email', 'IS_EMAIL', {}],
      ...BLANK_OR_INVISIBLE_EMAILS.map((email): [object, string, string, object] => [
        { email },
        'email',
        'IS_EMAIL',
        {},
      ]),
      [{ name: '   ' }, 'name', 'IS_NOT_EMPTY', {}],
      [{ name: 'n'.repeat(101) }, 'name', 'MAX_LENGTH', {}],
      [{ name: `${'n'.repeat(99)}\u2764\uFE0F` }, 'name', 'MAX_LENGTH', {}],
      [{ name: 'Erika\u0000Muster' }, 'name', 'MATCHES', {}],
      [{ language: 'fr' }, 'language', 'IS_IN', {}],
      [{ invitationToken: 'too-short' }, 'invitationToken', 'MATCHES', {}],
      [{ isInstanceAdmin: true }, 'isInstanceAdmin', 'UNKNOWN_FIELD', {}],
    ])('rejects %j with a field error and creates nothing', async (change, field, code, params) => {
      const body = { ...person('invalid@example.org'), ...change };
      const { response } = await register(body);
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: { [field]: { code, params } },
      });
      expect(response.text).not.toContain(body.password);
      expect(await userCount('invalid@example.org')).toBe(0);
    });

    it('needs the CSRF token of a pre-session and the app origin', async () => {
      const noToken = await request(server)
        .post('/api/auth/register')
        .set({ Origin: 'https://fintrack.test', 'Sec-Fetch-Site': 'same-origin' })
        .send(person('csrf@example.org'));
      expect(noToken.status).toBe(403);
      expect(noToken.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
      const pre = await fetchCsrf(server, { ip: clientIp() });
      const foreign = await request(server)
        .post('/api/auth/register')
        .set({ ...withSession(pre), Origin: 'https://evil.example' })
        .send(person('csrf@example.org'));
      expect(foreign.status).toBe(403);
      expect(await userCount('csrf@example.org')).toBe(0);
    });

    it('lets exactly one of two simultaneous sign-ups with the same address succeed', async () => {
      const first = await fetchCsrf(server, { ip: clientIp() });
      const second = await fetchCsrf(server, { ip: clientIp() });
      const responses = await Promise.all(
        [first, second].map((pre) =>
          request(server)
            .post('/api/auth/register')
            .set(withSession(pre))
            .send(person('race@example.org')),
        ),
      );
      expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
      expect(await userCount('race@example.org')).toBe(1);
    });
  });

  describe('in invite mode', () => {
    beforeEach(async () => {
      await setMode('invite');
    });

    it('answers 403 REGISTRATION_CLOSED without an invitation', async () => {
      const { response } = await register(person('nobody@example.org'));
      expect(response.status).toBe(403);
      expect(response.body).toEqual({
        type: 'about:blank',
        title: 'Forbidden',
        status: 403,
        code: ErrorCode.REGISTRATION_CLOSED,
        params: {},
      });
      expect(await userCount('nobody@example.org')).toBe(0);
    });

    it('does not reveal a taken address without an invitation', async () => {
      const { response } = await register(person('admin@example.org'));
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ErrorCode.REGISTRATION_CLOSED });
    });

    it('signs up with an invitation link and uses it up', async () => {
      const invitation = await createAppInvitation(app);
      const { response } = await register({
        ...person('linked@example.org'),
        invitationToken: invitation.token,
      });
      expect(response.status).toBe(200);
      const [user] = await dataSource.query('SELECT id FROM app_user WHERE email = $1', [
        'linked@example.org',
      ]);
      expect(await invitationRow(invitation.id)).toEqual({
        accepted_by: user.id,
        accepted_at: clock.now(),
      });
      const [event] = await dataSource.query(
        `SELECT target_type, target_id, meta FROM audit_event WHERE action = 'auth.signUp' AND actor_user_id = $1`,
        [user.id],
      );
      expect(event).toEqual({
        target_type: 'app_invitation',
        target_id: invitation.id,
        meta: { ip: expect.any(String), via: 'appInvitation' },
      });

      const again = await register({
        ...person('second@example.org'),
        invitationToken: invitation.token,
      });
      expect(again.response.status).toBe(404);
      expect(again.response.body).toMatchObject({ code: ErrorCode.INVITATION_INVALID });
      expect(await userCount('second@example.org')).toBe(0);
    });

    it('accepts an invitation bound to an address only for exactly that address', async () => {
      const invitation = await createAppInvitation(app, 'Bound@Example.org');
      const other = await register({
        ...person('other@example.org'),
        invitationToken: invitation.token,
      });
      expect(other.response.status).toBe(403);
      expect(other.response.body).toMatchObject({ code: ErrorCode.INVITATION_EMAIL_MISMATCH });
      expect(await userCount('other@example.org')).toBe(0);
      expect(await invitationRow(invitation.id)).toEqual({ accepted_by: null, accepted_at: null });

      const same = await register({
        ...person(' bound@EXAMPLE.org '),
        invitationToken: invitation.token,
      });
      expect(same.response.status).toBe(200);
    });

    it('keeps the invitation when the address already has an account', async () => {
      const invitation = await createAppInvitation(app);
      const { response } = await register({
        ...person('admin@example.org'),
        invitationToken: invitation.token,
      });
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: ErrorCode.EMAIL_TAKEN });
      expect(await invitationRow(invitation.id)).toEqual({ accepted_by: null, accepted_at: null });
    });

    it('answers 404 INVITATION_INVALID for unknown, expired and revoked invitations alike', async () => {
      const expired = await createAppInvitation(app);
      await dataSource.query(
        `UPDATE app_invitation SET created_at = $1, expires_at = $2 WHERE id = $3`,
        [
          new Date(clock.now().getTime() - 8 * DAY),
          new Date(clock.now().getTime() - DAY),
          expired.id,
        ],
      );
      const revoked = await createAppInvitation(app);
      await dataSource.query('UPDATE app_invitation SET revoked_at = now() WHERE id = $1', [
        revoked.id,
      ]);
      const unknown = 'A'.repeat(43);
      const bodies = [];
      for (const token of [expired.token, revoked.token, unknown]) {
        const { response } = await register({
          ...person('late@example.org'),
          invitationToken: token,
        });
        expect(response.status).toBe(404);
        bodies.push(response.text);
      }
      expect(new Set(bodies).size).toBe(1);
      expect(await userCount('late@example.org')).toBe(0);
    });

    it('lets exactly one of two simultaneous sign-ups with the same invitation succeed', async () => {
      const invitation = await createAppInvitation(app);
      const first = await fetchCsrf(server, { ip: clientIp() });
      const second = await fetchCsrf(server, { ip: clientIp() });
      const responses = await Promise.all([
        request(server)
          .post('/api/auth/register')
          .set(withSession(first))
          .send({ ...person('first@example.org'), invitationToken: invitation.token }),
        request(server)
          .post('/api/auth/register')
          .set(withSession(second))
          .send({ ...person('second-race@example.org'), invitationToken: invitation.token }),
      ]);
      expect(responses.map((response) => response.status).sort()).toEqual([200, 404]);
      const users = await dataSource.query(
        `SELECT count(*)::int AS count FROM app_user WHERE email IN ('first@example.org', 'second-race@example.org')`,
      );
      expect(users).toEqual([{ count: 1 }]);
    });
  });

  describe('in closed mode', () => {
    beforeEach(async () => {
      await setMode('closed');
    });

    it('answers 403 REGISTRATION_CLOSED with or without an app invitation and keeps the invitation', async () => {
      const invitation = await createAppInvitation(app);
      for (const body of [
        person('closed@example.org'),
        { ...person('closed@example.org'), invitationToken: invitation.token },
      ]) {
        const { response } = await register(body);
        expect(response.status).toBe(403);
        expect(response.body).toMatchObject({ code: ErrorCode.REGISTRATION_CLOSED });
      }
      expect(await userCount('closed@example.org')).toBe(0);
      expect(await invitationRow(invitation.id)).toEqual({ accepted_by: null, accepted_at: null });
    });
  });

  describe('POST /api/invitations/preview', () => {
    beforeEach(async () => {
      await setMode('invite');
    });

    it('describes an app invitation without its address', async () => {
      const link = await createAppInvitation(app);
      const bound = await createAppInvitation(app, 'secret-invitee@example.org');
      const linkPreview = await preview(link.token);
      expect(linkPreview.status).toBe(200);
      expect(linkPreview.body).toEqual({
        kind: 'app',
        expiresAt: new Date(clock.now().getTime() + 7 * DAY).toISOString(),
        boundToEmail: false,
        signupAllowed: true,
        household: null,
      });
      const boundPreview = await preview(bound.token);
      expect(boundPreview.body).toMatchObject({
        kind: 'app',
        boundToEmail: true,
        signupAllowed: true,
      });
      expect(boundPreview.text).not.toContain('secret-invitee');
    });

    it('reports that sign-up is not allowed in closed mode', async () => {
      const invitation = await createAppInvitation(app);
      await setMode('closed');
      const response = await preview(invitation.token);
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ signupAllowed: false });
    });

    it('answers 404 INVITATION_INVALID for unknown, expired, used and revoked invitations alike', async () => {
      const expired = await createAppInvitation(app);
      await dataSource.query(
        `UPDATE app_invitation SET created_at = $1, expires_at = $2 WHERE id = $3`,
        [new Date(clock.now().getTime() - 7 * DAY), clock.now(), expired.id],
      );
      const used = await createAppInvitation(app);
      await register({ ...person('used@example.org'), invitationToken: used.token });
      const revoked = await createAppInvitation(app);
      await dataSource.query('UPDATE app_invitation SET revoked_at = now() WHERE id = $1', [
        revoked.id,
      ]);
      const texts = [];
      for (const token of [expired.token, used.token, revoked.token, 'B'.repeat(43)]) {
        const response = await preview(token);
        expect(response.status).toBe(404);
        expect(response.body).toMatchObject({ code: ErrorCode.INVITATION_INVALID });
        texts.push(response.text);
      }
      expect(new Set(texts).size).toBe(1);
    });

    it.each([[undefined], [''], ['short'], [42], ['A'.repeat(42) + '=']])(
      'rejects the token %j as invalid input',
      async (token) => {
        const response = await preview(token);
        expect(response.status).toBe(400);
        expect(response.body).toMatchObject({ code: ErrorCode.VALIDATION_FAILED });
      },
    );

    it('needs the CSRF token of a pre-session', async () => {
      const invitation = await createAppInvitation(app);
      const response = await request(server)
        .post('/api/invitations/preview')
        .set({ Origin: 'https://fintrack.test', 'Sec-Fetch-Site': 'same-origin' })
        .send({ token: invitation.token });
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
    });
  });

  describe('rate limits', () => {
    beforeEach(async () => {
      await setMode('open');
    });

    it('allows 10 sign-ups per 15 minutes from one address', async () => {
      const ip = '198.51.100.250';
      const pre = await fetchCsrf(server, { ip });
      const statuses: number[] = [];
      for (let index = 0; index < 11; index++) {
        const response = await request(server)
          .post('/api/auth/register')
          .set(withSession(pre, ip))
          .send({ ...person(`limit${index}@example.org`), password: 'zu kurz' });
        statuses.push(response.status);
      }
      expect(statuses.slice(0, 10)).toEqual(Array(10).fill(400));
      expect(statuses[10]).toBe(429);
      clock.advance(15 * 60 * 1000);
    });

    it('allows 30 previews per 15 minutes from one address', async () => {
      const ip = '198.51.100.251';
      const pre = await fetchCsrf(server, { ip });
      const statuses: number[] = [];
      for (let index = 0; index < 31; index++) {
        const response = await request(server)
          .post('/api/invitations/preview')
          .set(withSession(pre, ip))
          .send({ token: 'C'.repeat(43) });
        statuses.push(response.status);
      }
      expect(statuses.slice(0, 30)).toEqual(Array(30).fill(404));
      expect(statuses[30]).toBe(429);
      clock.advance(15 * 60 * 1000);
    });
  });
});

describe('sign-up before the instance setup (ADR 0010)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;

  beforeAll(async () => {
    // No user exists: the instance still needs its admin (A00).
    app = await createTestApp(testConfig(await createTestDatabase()), []);
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  const post = async (path: string, body: Record<string, unknown>) => {
    const ip = clientIp();
    const pre = await fetchCsrf(server, { ip });
    return request(server).post(path).set(withSession(pre, ip)).send(body);
  };

  const users = async () =>
    (await dataSource.query(
      `SELECT u.email, s.admin_user_id IS NOT NULL AS administrator
         FROM app_user u LEFT JOIN instance_settings s ON s.admin_user_id = u.id`,
    )) as { email: string; administrator: boolean }[];

  it('refuses sign-up in open mode, so the setup still creates the instance admin', async () => {
    await dataSource.query(`UPDATE instance_settings SET registration_mode = 'open'`);
    try {
      const response = await post('/api/auth/register', person('early@example.org'));
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ErrorCode.REGISTRATION_CLOSED });
      expect(await users()).toEqual([]);
    } finally {
      await dataSource.query(`UPDATE instance_settings SET registration_mode = 'invite'`);
    }
  });

  it('refuses sign-up with an app invitation and reports signupAllowed false', async () => {
    const invitation = await createAppInvitation(app);
    const token = invitation.token;
    const previewed = await post('/api/invitations/preview', { token });
    expect(previewed.status).toBe(200);
    expect(previewed.body).toMatchObject({ kind: 'app', signupAllowed: false });

    const response = await post('/api/auth/register', {
      ...person('invited-early@example.org'),
      invitationToken: token,
    });
    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: ErrorCode.REGISTRATION_CLOSED });
    expect(await users()).toEqual([]);
    const [row] = await dataSource.query('SELECT accepted_at FROM app_invitation WHERE id = $1', [
      invitation.id,
    ]);
    expect(row.accepted_at).toBeNull();

    const setup = await post('/api/setup', person('admin-first@example.org'));
    expect(setup.status).toBe(200);
    expect(await users()).toEqual([{ email: 'admin-first@example.org', administrator: true }]);
    const later = await post('/api/invitations/preview', { token });
    expect(later.body).toMatchObject({ signupAllowed: true });
  });
});
