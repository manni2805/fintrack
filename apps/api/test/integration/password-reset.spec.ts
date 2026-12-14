import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PasswordHasher } from '../../src/auth/password/password-hasher.js';
import { PasswordResetLinks } from '../../src/auth/password/password-reset-links.js';
import { RATE_LIMITS, counterKey, windowStart } from '../../src/auth/rate-limit/rate-limits.js';
import { SecurityCleanup } from '../../src/auth/session/security-cleanup.js';
import { whileLocked } from './locks.js';
import {
  type SeededUser,
  TestClock,
  cookieHeader,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedUser,
  signIn,
  testConfig,
  withSession,
} from './support.js';

const HOUR = 60 * 60 * 1000;
const NEW_PASSWORD = 'a brand new and long passphrase';

let ipCounter = 0;
const clientIp = () => `192.0.2.${++ipCounter}`;

describe('password reset by link (ADR 0001, ADR 0012)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  const clock = new TestClock(new Date('2026-12-10T09:00:00.000Z'));

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  /** A reset link as the CLI creates it; returns the token from its fragment. */
  const resetToken = async (user: SeededUser): Promise<string> => {
    const { link } = await app.get(PasswordResetLinks).create({ userId: user.id, origin: 'cli' });
    expect(link).toMatch(/^https:\/\/fintrack\.test\/reset-password#token=[A-Za-z0-9_-]{43}$/);
    return link.split('#token=')[1]!;
  };

  const reset = async (body: Record<string, unknown>, ip = clientIp()) => {
    const pre = await fetchCsrf(server, { ip });
    return request(server).post('/api/auth/password/reset').set(withSession(pre, ip)).send(body);
  };

  const canSignIn = async (email: string, password: string) => {
    const pre = await fetchCsrf(server, { ip: clientIp() });
    const response = await request(server)
      .post('/api/auth/login')
      .set(withSession(pre))
      .send({ email, password });
    return response.status === 200;
  };

  const me = (token: string) =>
    request(server).get('/api/auth/me').set('Cookie', cookieHeader(token));

  it('sets the new password, ends every session of the user and uses the link up', async () => {
    const user = await seedUser(app, { email: 'reset@example.org' });
    const other = await seedUser(app, { email: 'bystander@example.org' });
    const first = await signIn(server, user, clientIp());
    const second = await signIn(server, user, clientIp());
    const bystander = await signIn(server, other, clientIp());
    const token = await resetToken(user);

    const response = await reset({ token, password: NEW_PASSWORD }, '192.0.2.200');
    expect(response.status).toBe(204);
    expect(response.text).toBe('');

    expect((await me(first.token)).status).toBe(401);
    expect((await me(second.token)).status).toBe(401);
    expect((await me(bystander.token)).status).toBe(200);
    expect(await canSignIn(user.email, user.password)).toBe(false);
    expect(await canSignIn(user.email, NEW_PASSWORD)).toBe(true);

    const [row] = await dataSource.query(
      'SELECT used_at, password_changed_at FROM password_reset_token t JOIN app_user u ON u.id = t.user_id WHERE t.user_id = $1',
      [user.id],
    );
    expect(row).toEqual({ used_at: clock.now(), password_changed_at: clock.now() });
    const [event] = await dataSource.query(
      `SELECT actor_user_id, target_type, target_id, meta FROM audit_event WHERE action = 'auth.password.reset'`,
    );
    expect(event).toEqual({
      actor_user_id: user.id,
      target_type: 'app_user',
      target_id: user.id,
      meta: { ip: '192.0.2.200', origin: 'cli', endedSessions: 2 },
    });

    const again = await reset({ token, password: 'yet another long passphrase' });
    expect(again.status).toBe(404);
    expect(again.body).toMatchObject({ code: ErrorCode.RESET_TOKEN_INVALID });
  });

  it('answers 404 RESET_TOKEN_INVALID for unknown, expired, used and replaced links alike', async () => {
    const replacing = await seedUser(app, { email: 'replaced@example.org' });
    const replaced = await resetToken(replacing);
    await resetToken(replacing);
    const expiring = await seedUser(app, { email: 'expired@example.org' });
    const expired = await resetToken(expiring);
    clock.advance(24 * HOUR);
    const using = await seedUser(app, { email: 'used@example.org' });
    const used = await resetToken(using);
    expect((await reset({ token: used, password: NEW_PASSWORD })).status).toBe(204);

    const texts: string[] = [];
    for (const token of [replaced, expired, used, 'D'.repeat(43)]) {
      const response = await reset({ token, password: 'another long passphrase here' });
      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        type: 'about:blank',
        title: 'Not Found',
        status: 404,
        code: ErrorCode.RESET_TOKEN_INVALID,
        params: {},
      });
      texts.push(response.text);
    }
    expect(new Set(texts).size).toBe(1);
  });

  it.each([
    [{ password: 'zu kurz' }, 'password', 'PASSWORD_TOO_SHORT', { min: 12 }],
    [{ password: 'x'.repeat(129) }, 'password', 'PASSWORD_TOO_LONG', { max: 128 }],
    [{ password: 'PasswordPassword' }, 'password', 'PASSWORD_TOO_COMMON', {}],
  ])(
    'rejects %j with a field error and keeps the link usable',
    async (change, field, code, params) => {
      const user = await seedUser(app, { email: `policy-${code.toLowerCase()}@example.org` });
      const token = await resetToken(user);
      const response = await reset({ token, ...change });
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: { [field]: { code, params } },
      });
      expect((await reset({ token, password: NEW_PASSWORD })).status).toBe(204);
    },
  );

  it.each([
    [{ token: 'short', password: NEW_PASSWORD }, 'token', 'MATCHES'],
    [{ password: NEW_PASSWORD }, 'token', 'IS_STRING'],
    [{ token: 'E'.repeat(43) }, 'password', 'IS_STRING'],
    [{ token: 'E'.repeat(43), password: NEW_PASSWORD, userId: 'x' }, 'userId', 'UNKNOWN_FIELD'],
  ])('rejects %j as invalid input', async (body, field, code) => {
    const response = await reset(body);
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      code: ErrorCode.VALIDATION_FAILED,
      errors: { [field]: { code } },
    });
  });

  it('needs the CSRF token of a pre-session', async () => {
    const user = await seedUser(app, { email: 'csrf@example.org' });
    const token = await resetToken(user);
    const response = await request(server)
      .post('/api/auth/password/reset')
      .set({ Origin: 'https://fintrack.test', 'Sec-Fetch-Site': 'same-origin' })
      .send({ token, password: NEW_PASSWORD });
    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
    expect((await reset({ token, password: NEW_PASSWORD })).status).toBe(204);
  });

  it('lets a user whose pepper was lost sign in again', async () => {
    const lost = await new PasswordHasher({ id: 9, value: 'y'.repeat(40), previous: null }).hash(
      'a password nobody can verify',
    );
    const user = await seedUser(app, { email: 'lost@example.org', hash: lost.hash, pepperId: 9 });
    expect((await reset({ token: await resetToken(user), password: NEW_PASSWORD })).status).toBe(
      204,
    );
    expect(await canSignIn(user.email, NEW_PASSWORD)).toBe(true);
    const [row] = await dataSource.query('SELECT password_pepper_id FROM app_user WHERE id = $1', [
      user.id,
    ]);
    expect(row).toEqual({ password_pepper_id: 1 });
  });

  it('lets exactly one of two simultaneous resets with the same link succeed', async () => {
    const user = await seedUser(app, { email: 'race@example.org' });
    const token = await resetToken(user);
    const first = await fetchCsrf(server, { ip: clientIp() });
    const second = await fetchCsrf(server, { ip: clientIp() });
    const responses = await Promise.all([
      request(server)
        .post('/api/auth/password/reset')
        .set(withSession(first))
        .send({ token, password: 'the first long passphrase' }),
      request(server)
        .post('/api/auth/password/reset')
        .set(withSession(second))
        .send({ token, password: 'the second long passphrase' }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([204, 404]);
    const winner = responses[0]!.status === 204 ? 'the first' : 'the second';
    expect(await canSignIn(user.email, `${winner} long passphrase`)).toBe(true);
  });

  it('makes one link after the other for requests at the same time', async () => {
    const user = await seedUser(app, { email: 'parallel-links@example.org' });
    const create = () => app.get(PasswordResetLinks).create({ userId: user.id, origin: 'self' });
    const created = await whileLocked(
      dataSource,
      ['SELECT 1 FROM app_user WHERE id = $1 FOR UPDATE', [user.id]],
      [create, create, create],
    );
    // Every request gets its link, and the last one replaced the others.
    const tokens = created.map(({ link }) => link.split('#token=')[1]!);
    expect(new Set(tokens).size).toBe(3);
    const statuses: number[] = [];
    for (const token of tokens) {
      statuses.push((await reset({ token, password: NEW_PASSWORD })).status);
    }
    expect(statuses.sort()).toEqual([204, 404, 404]);
  });

  it('allows 10 resets per 15 minutes from one address', async () => {
    const ip = '192.0.2.250';
    const pre = await fetchCsrf(server, { ip });
    const statuses: number[] = [];
    for (let index = 0; index < 11; index++) {
      const response = await request(server)
        .post('/api/auth/password/reset')
        .set(withSession(pre, ip))
        .send({ token: 'F'.repeat(43), password: NEW_PASSWORD });
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(404));
    expect(statuses[10]).toBe(429);
    clock.advance(15 * 60 * 1000);
  });

  it('deletes expired links in the periodic clean-up', async () => {
    const user = await seedUser(app, { email: 'cleanup@example.org' });
    await resetToken(user);
    const count = async () =>
      (
        (await dataSource.query(
          'SELECT count(*)::int AS count FROM password_reset_token WHERE user_id = $1',
          [user.id],
        )) as { count: number }[]
      )[0]!.count;
    await app.get(SecurityCleanup).run();
    expect(await count()).toBe(1);
    clock.advance(24 * HOUR);
    await app.get(SecurityCleanup).run();
    expect(await count()).toBe(0);
  });

  it('lifts the per-account sign-in limit, so a reset gets a locked-out owner back in', async () => {
    const user = await seedUser(app, { email: 'Locked.Out@example.org' });
    const { signInAccount } = RATE_LIMITS;
    // Attempts from many addresses used up the limit for this account (arc42 section 11).
    await dataSource.query(
      'INSERT INTO rate_limit_counter (key_hash, window_start, hits) VALUES ($1, $2, $3)',
      [
        counterKey(signInAccount.name, user.email.toLowerCase()),
        windowStart(clock.now(), signInAccount.windowMs),
        signInAccount.limit + 1,
      ],
    );
    const pre = await fetchCsrf(server, { ip: clientIp() });
    const blocked = await request(server)
      .post('/api/auth/login')
      .set(withSession(pre))
      .send({ email: user.email, password: user.password });
    expect(blocked.status).toBe(429);

    const token = await resetToken(user);
    expect((await reset({ token, password: NEW_PASSWORD })).status).toBe(204);
    expect(await canSignIn(user.email, NEW_PASSWORD)).toBe(true);
  });
});
