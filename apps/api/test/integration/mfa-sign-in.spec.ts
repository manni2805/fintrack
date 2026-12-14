import { ErrorCode, MFA_CODE_INVALID } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PasswordResetLinks } from '../../src/auth/password/password-reset-links.js';
import { sha256 } from '../../src/auth/session/tokens.js';
import { type Authenticator, enrolAuthenticator } from './mfa-support.js';
import {
  type BrowserSession,
  type SeededUser,
  TestClock,
  auditEvents,
  cookieHeader,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedUser,
  sessionCookieOf,
  testConfig,
  withSession,
} from './support.js';

const MINUTE = 60 * 1000;
let ipCounter = 0;
const clientIp = () => {
  ipCounter += 1;
  return `10.1.${Math.floor(ipCounter / 250)}.${(ipCounter % 250) + 1}`;
};

describe('sign-in with a second factor (ADR 0024)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  const clock = new TestClock(new Date('2026-12-14T09:00:00.000Z'));
  let userCounter = 0;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  const newUser = async (): Promise<{ user: SeededUser; authenticator: Authenticator }> => {
    // Every user starts with an empty rate-limit window.
    clock.advance(15 * MINUTE);
    const user = await seedUser(app, { email: `mfa-${++userCounter}@example.org` });
    return { user, authenticator: await enrolAuthenticator(app, clock, user) };
  };

  const login = async (user: SeededUser, ip = clientIp()) => {
    const pre = await fetchCsrf(server, { ip });
    return request(server)
      .post('/api/auth/login')
      .set(withSession(pre, ip))
      .send({ email: user.email, password: user.password });
  };

  /** The browser after the right password: it holds the cookie of a pending sign-in. */
  const pendingSignIn = async (user: SeededUser): Promise<BrowserSession> => {
    const response = await login(user);
    expect(response.body).toEqual({ status: 'mfaRequired' });
    return fetchCsrf(server, { token: sessionCookieOf(response) });
  };

  const verify = (session: BrowserSession, code: unknown, ip = clientIp()) =>
    request(server).post('/api/auth/mfa/verify').set(withSession(session, ip)).send({ code });

  const expectCodeRefused = (response: request.Response) => {
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      code: ErrorCode.VALIDATION_FAILED,
      errors: { code: { code: MFA_CODE_INVALID, params: {} } },
    });
    expect(sessionCookieOf(response)).toBeUndefined();
  };

  const expectExpired = (response: request.Response) => {
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: ErrorCode.MFA_SIGN_IN_EXPIRED });
  };

  const me = (token: string) =>
    request(server).get('/api/auth/me').set('Cookie', cookieHeader(token));

  it('asks for a code after the right password and signs nobody in', async () => {
    const { user } = await newUser();
    const response = await login(user);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'mfaRequired' });
    expect((await me(sessionCookieOf(response)!)).status).toBe(401);
    expect(await auditEvents(app, 'auth.signIn.mfaRequired')).toContainEqual(
      expect.objectContaining({
        actor_user_id: null,
        target_id: user.id,
        meta: { ip: expect.any(String), purpose: 'verify' },
      }),
    );
    const succeeded = await auditEvents(app, 'auth.signIn.succeeded');
    expect(succeeded.filter((event) => event.actor_user_id === user.id)).toEqual([]);
  });

  it('answers a wrong password as before, without a word about the second factor', async () => {
    const { user } = await newUser();
    const response = await login({ ...user, password: 'not the right password' });
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: ErrorCode.INVALID_CREDENTIALS });
  });

  it('signs in with a code of the authenticator and rotates the session', async () => {
    const { user, authenticator } = await newUser();
    const pending = await pendingSignIn(user);
    const response = await verify(pending, authenticator.code());
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'signedIn' });
    const token = sessionCookieOf(response)!;
    expect(token).not.toBe(pending.token);
    expect((await me(token)).body).toMatchObject({ user: { email: user.email } });
    const [row] = await dataSource.query(
      'SELECT auth_method, mfa_verified_at, reauthenticated_at FROM user_session WHERE token_hash = $1',
      [sha256(token)],
    );
    expect(row).toEqual({
      auth_method: 'password',
      mfa_verified_at: clock.now(),
      reauthenticated_at: clock.now(),
    });
    expect(
      await dataSource.query('SELECT id FROM user_session WHERE token_hash = $1', [
        sha256(pending.token),
      ]),
    ).toEqual([]);
    expect(await auditEvents(app, 'auth.signIn.succeeded')).toContainEqual(
      expect.objectContaining({ actor_user_id: user.id }),
    );
  });

  it('signs in with a recovery code, once, and audits it without the code', async () => {
    const { user, authenticator } = await newUser();
    const [code] = authenticator.recoveryCodes;
    const response = await verify(await pendingSignIn(user), code!.toLowerCase());
    expect(response.body).toEqual({ status: 'signedIn' });
    expect(await auditEvents(app, 'auth.mfa.recoveryCodeUsed')).toEqual([
      expect.objectContaining({
        actor_user_id: user.id,
        target_id: user.id,
        meta: { ip: expect.any(String), recoveryCodesLeft: 9 },
      }),
    ]);
    expectCodeRefused(await verify(await pendingSignIn(user), code));
  });

  it('refuses a wrong code, stays pending and audits the failure', async () => {
    const { user, authenticator } = await newUser();
    const pending = await pendingSignIn(user);
    const wrong = authenticator.wrongCode();
    expectCodeRefused(await verify(pending, wrong));
    const failures = await auditEvents(app, 'auth.mfa.failed');
    expect(failures.at(-1)).toMatchObject({
      actor_user_id: null,
      target_id: user.id,
      meta: { ip: expect.any(String), reason: 'wrong_code', step: 'signIn' },
    });
    expect(JSON.stringify(failures)).not.toContain(wrong);
    expect((await verify(pending, authenticator.code())).status).toBe(200);
  });

  it('refuses a code that was already used, with the same answer', async () => {
    const { user, authenticator } = await newUser();
    const code = authenticator.code();
    expect((await verify(await pendingSignIn(user), code)).status).toBe(200);
    expectCodeRefused(await verify(await pendingSignIn(user), code));
  });

  it('lets exactly one of two simultaneous sign-ins use a code', async () => {
    const { user, authenticator } = await newUser();
    const sessions = [await pendingSignIn(user), await pendingSignIn(user)];
    const code = authenticator.code();
    const statuses = (await Promise.all(sessions.map((session) => verify(session, code)))).map(
      (response) => response.status,
    );
    expect(statuses.sort()).toEqual([200, 400]);
  });

  it('never signs in twice with one pending sign-in', async () => {
    const { user, authenticator } = await newUser();
    const pending = await pendingSignIn(user);
    const codes = [authenticator.code(), authenticator.recoveryCodes[0]!];
    const responses = await Promise.all(codes.map((code) => verify(pending, code)));
    expect(responses.filter((response) => response.status === 200)).toHaveLength(1);
  });

  it("does not accept another user's code", async () => {
    const { user } = await newUser();
    const other = await newUser();
    const pending = await pendingSignIn(user);
    expectCodeRefused(await verify(pending, other.authenticator.code()));
    expectCodeRefused(await verify(pending, other.authenticator.recoveryCodes[0]));
  });

  it.each([undefined, null, 123456, '', 'x'.repeat(65)])(
    'answers 400 for the body code %j',
    async (code) => {
      const { user } = await newUser();
      const response = await verify(await pendingSignIn(user), code);
      expect(response.status).toBe(400);
      expect(response.body.errors).toHaveProperty('code');
    },
  );

  it('needs the pending sign-in: anonymous and signed-in browsers get 401', async () => {
    const { user, authenticator } = await newUser();
    const anonymous = await fetchCsrf(server, { ip: clientIp() });
    expectExpired(await verify(anonymous, authenticator.code()));
    const signedIn = await verify(await pendingSignIn(user), authenticator.code());
    const session = await fetchCsrf(server, { token: sessionCookieOf(signedIn) });
    expectExpired(await verify(session, authenticator.recoveryCodes[0]));
  });

  it('needs the right origin and the CSRF token', async () => {
    const { user, authenticator } = await newUser();
    const pending = await pendingSignIn(user);
    const call = (headers: Record<string, string>) =>
      request(server)
        .post('/api/auth/mfa/verify')
        .set(headers)
        .send({ code: authenticator.code() });
    const refused: Record<string, string>[] = [
      { ...withSession(pending), Origin: 'https://evil.example' },
      { ...withSession(pending), 'Sec-Fetch-Site': 'cross-site' },
      { ...withSession(pending), 'X-CSRF-Token': 'x'.repeat(43) },
      { Cookie: cookieHeader(pending.token) },
    ];
    for (const headers of refused) {
      const response = await call(headers);
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
    }
  });

  it('ends after 10 minutes: the old token is refused, a new one leads to the clear answer', async () => {
    const { user, authenticator } = await newUser();
    const pending = await pendingSignIn(user);
    clock.advance(10 * MINUTE);
    expect((await verify(pending, authenticator.code())).body).toMatchObject({
      code: ErrorCode.CSRF_INVALID,
    });
    const fresh = await fetchCsrf(server, { token: pending.token, ip: clientIp() });
    expect(fresh.token).not.toBe(pending.token);
    expectExpired(await verify(fresh, authenticator.code()));
  });

  it('ends after 5 wrong codes, so the right one comes too late', async () => {
    const { user, authenticator } = await newUser();
    const pending = await pendingSignIn(user);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expectCodeRefused(await verify(pending, authenticator.wrongCode()));
    }
    // The next window: only the limit of the pending sign-in is left.
    clock.advance(9 * MINUTE);
    const fresh = await fetchCsrf(server, { token: pending.token, ip: clientIp() });
    expect(fresh.token).not.toBe(pending.token);
    expectExpired(await verify(fresh, authenticator.code()));
  });

  it('allows 5 codes per account in 15 minutes, from any address and sign-in', async () => {
    const { user, authenticator } = await newUser();
    const other = await newUser();
    for (const count of [3, 2]) {
      const pending = await pendingSignIn(user);
      for (let attempt = 0; attempt < count; attempt += 1) {
        expectCodeRefused(await verify(pending, authenticator.wrongCode()));
      }
    }
    const limited = await verify(await pendingSignIn(user), authenticator.code());
    expect(limited.status).toBe(429);
    expect(limited.body).toMatchObject({ code: ErrorCode.RATE_LIMITED });
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect((await verify(await pendingSignIn(other.user), other.authenticator.code())).status).toBe(
      200,
    );

    clock.advance(15 * MINUTE);
    expect((await verify(await pendingSignIn(user), authenticator.code())).status).toBe(200);
  });

  it('starts counting again after a right code', async () => {
    const { user, authenticator } = await newUser();
    for (let round = 0; round < 2; round += 1) {
      const pending = await pendingSignIn(user);
      for (let attempt = 0; attempt < 4; attempt += 1) {
        expectCodeRefused(await verify(pending, authenticator.wrongCode()));
      }
      expect((await verify(pending, authenticator.recoveryCodes[round])).status).toBe(200);
    }
  });

  it('allows 20 codes per address in 15 minutes, whatever the account', async () => {
    const ip = clientIp();
    const { user, authenticator } = await newUser();
    const anonymous = await fetchCsrf(server, { ip: clientIp() });
    for (let attempt = 0; attempt < 20; attempt += 1) {
      expectExpired(await verify(anonymous, '000000', ip));
    }
    expect((await verify(await pendingSignIn(user), authenticator.code(), ip)).status).toBe(429);
    expect((await verify(await pendingSignIn(user), authenticator.code())).status).toBe(200);
  });

  it('clears the sign-in counters only when the sign-in is complete', async () => {
    const { user, authenticator } = await newUser();
    const ip = clientIp();
    const hits = async () =>
      Number(
        (
          await dataSource.query(
            'SELECT coalesce(max(hits), 0) AS hits FROM rate_limit_counter WHERE key_hash = $1',
            [sha256(`signIn.account.1h\u0000${user.email}`)],
          )
        )[0].hits,
      );
    await login(user, ip);
    const second = await login(user, ip);
    expect(await hits()).toBe(2);
    const pending = await fetchCsrf(server, { token: sessionCookieOf(second) });
    expect((await verify(pending, authenticator.code(), ip)).status).toBe(200);
    expect(await hits()).toBe(0);
  });

  it('treats a secret of a lost pepper like a wrong code; a recovery code still works', async () => {
    const { user, authenticator } = await newUser();
    await dataSource.query('UPDATE user_totp SET secret_pepper_id = 99 WHERE user_id = $1', [
      user.id,
    ]);
    const pending = await pendingSignIn(user);
    expectCodeRefused(await verify(pending, authenticator.code()));
    expect((await auditEvents(app, 'auth.mfa.failed')).at(-1)).toMatchObject({
      target_id: user.id,
      meta: { reason: 'unreadable_secret' },
    });
    expect((await verify(pending, authenticator.recoveryCodes[0])).status).toBe(200);
  });

  it('is still needed after a password reset, which signs nobody in', async () => {
    const { user, authenticator } = await newUser();
    const { link } = await app.get(PasswordResetLinks).create({ userId: user.id, origin: 'cli' });
    const password = 'a brand new and long passphrase';
    const pre = await fetchCsrf(server, { ip: clientIp() });
    const reset = await request(server)
      .post('/api/auth/password/reset')
      .set(withSession(pre))
      .send({ token: link.split('#token=')[1], password });
    expect(reset.status).toBe(204);
    expect((await me(pre.token)).status).toBe(401);
    const pending = await pendingSignIn({ ...user, password });
    expect((await verify(pending, authenticator.code())).status).toBe(200);
  });
});
