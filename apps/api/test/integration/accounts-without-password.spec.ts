import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PasswordHasher } from '../../src/auth/password/password-hasher.js';
import {
  AccountWithoutPasswordError,
  PasswordResetLinks,
} from '../../src/auth/password/password-reset-links.js';
import { PasswordStartupCheck } from '../../src/auth/password/password-startup-check.js';
import { runCli } from '../../src/cli/run-cli.js';
import { BackgroundTasks } from '../../src/common/background-tasks.js';
import { systemClock } from '../../src/common/clock.js';
import type { DatabaseConfig } from '../../src/config/app-config.js';
import { mailpitSmtp, mailsTo } from './mailpit.js';
import {
  APP_ORIGIN,
  type SeededUser,
  auditEvents,
  captureLogs,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedUser,
  signIn,
  testConfig,
  withSession,
} from './support.js';

const NEW_PASSWORD = 'a fresh and rather long passphrase';
let ipCounter = 0;
const clientIp = () => `198.51.100.${++ipCounter}`;

/**
 * An account without a password will sign in through OpenID Connect only (ADR 0024). Nothing
 * creates one yet; the rules are here so that slice cannot open a way in by accident.
 */
describe('accounts without a password (ADR 0024)', () => {
  let database: DatabaseConfig;
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;

  beforeAll(async () => {
    database = await createTestDatabase();
    app = await createTestApp(testConfig(database, { smtp: mailpitSmtp() }));
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  const removePassword = (user: SeededUser) =>
    dataSource.query(
      `UPDATE app_user SET password_hash = NULL, password_pepper_id = NULL, password_changed_at = NULL
        WHERE id = $1`,
      [user.id],
    );

  const withoutPassword = async (email: string) => {
    const user = await seedUser(app, { email });
    await removePassword(user);
    return user;
  };

  const post = async (path: string, body: Record<string, unknown>) =>
    request(server)
      .post(path)
      .set(withSession(await fetchCsrf(server, { ip: clientIp() })))
      .send(body);

  const resetLinks = (user: SeededUser) =>
    dataSource.query('SELECT id FROM password_reset_token WHERE user_id = $1 AND used_at IS NULL', [
      user.id,
    ]);

  const passwordOf = async (user: SeededUser) =>
    (
      await dataSource.query(
        'SELECT password_hash, password_pepper_id, password_changed_at FROM app_user WHERE id = $1',
        [user.id],
      )
    )[0];

  const NONE = { password_hash: null, password_pepper_id: null, password_changed_at: null };

  it('are refused at sign-in like a wrong password, after the same hashing work', async () => {
    const user = await withoutPassword('no-password@example.org');
    const other = await seedUser(app, { email: 'has-password@example.org' });
    const dummy = vi.spyOn(app.get(PasswordHasher), 'verifyDummy');
    const refused = await post('/api/auth/login', { email: user.email, password: user.password });
    expect(dummy).toHaveBeenCalledTimes(1);
    dummy.mockRestore();
    const wrong = await post('/api/auth/login', { email: other.email, password: 'not this one' });
    expect(refused.status).toBe(401);
    expect(refused.body).toMatchObject({ code: ErrorCode.INVALID_CREDENTIALS });
    expect(refused.text).toBe(wrong.text);
    expect(await auditEvents(app, 'auth.signIn.failed')).toContainEqual(
      expect.objectContaining({
        target_id: user.id,
        meta: { reason: 'no_password', ip: expect.any(String) },
      }),
    );
  });

  it('get no reset link: forgot password answers 204 and stays silent', async () => {
    const user = await withoutPassword('no-password-forgot@example.org');
    const response = await post('/api/auth/password/forgot', { email: user.email });
    expect(response.status).toBe(204);
    await app.get(BackgroundTasks).drain();
    expect(await resetLinks(user)).toEqual([]);
    expect(await mailsTo(user.email)).toEqual([]);
    expect(await auditEvents(app, 'auth.password.resetRequested')).toContainEqual(
      expect.objectContaining({
        target_id: user.id,
        meta: { ip: expect.any(String), accountFound: true, refused: 'no_password' },
      }),
    );
  });

  it.each(['self', 'admin', 'cli'] as const)('get no reset link of origin %s', async (origin) => {
    const user = await withoutPassword(`no-password-${origin}@example.org`);
    await expect(
      app.get(PasswordResetLinks).create({ userId: user.id, origin }),
    ).rejects.toBeInstanceOf(AccountWithoutPasswordError);
    expect(await resetLinks(user)).toEqual([]);
  });

  it('make the CLI say why there is no link', async () => {
    const user = await withoutPassword('no-password-cli-text@example.org');
    const out: string[] = [];
    const err: string[] = [];
    const code = await runCli(
      ['reset-link', user.email],
      () => ({ database, appOrigin: APP_ORIGIN, clock: systemClock }),
      { out: (text) => out.push(text), err: (text) => err.push(text) },
    );
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual([
      'This account signs in without a password, so there is nothing to reset. No link was created.',
    ]);
  });

  it('cannot use a reset link from before the password was removed', async () => {
    const user = await seedUser(app, { email: 'no-password-token@example.org' });
    const { link } = await app.get(PasswordResetLinks).create({ userId: user.id, origin: 'cli' });
    await removePassword(user);
    const response = await post('/api/auth/password/reset', {
      token: link.split('#token=')[1]!,
      password: NEW_PASSWORD,
    });
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: ErrorCode.RESET_TOKEN_INVALID });
    expect(await passwordOf(user)).toEqual(NONE);
  });

  it('cannot set a first password with the password change', async () => {
    const user = await seedUser(app, { email: 'no-password-change@example.org' });
    const session = await signIn(server, user, clientIp());
    await removePassword(user);
    const response = await request(server)
      .put('/api/auth/password')
      .set(withSession(session))
      .send({ currentPassword: user.password, newPassword: NEW_PASSWORD });
    expect(response.status).toBe(400);
    expect(response.body.errors).toEqual({
      currentPassword: { code: 'CURRENT_PASSWORD_INCORRECT', params: {} },
    });
    expect(await passwordOf(user)).toEqual(NONE);
  });

  it('are not counted as users of a lost pepper at start', async () => {
    const logs = await captureLogs(() => app.get(PasswordStartupCheck).run());
    expect(logs).not.toContain('unknown pepper id');
  });

  it('have all three password columns empty or none', async () => {
    const user = await seedUser(app, { email: 'half-password@example.org' });
    for (const column of ['password_hash', 'password_pepper_id', 'password_changed_at']) {
      await expect(
        dataSource.query(`UPDATE app_user SET ${column} = NULL WHERE id = $1`, [user.id]),
      ).rejects.toThrow(/ck_app_user_password_complete/);
    }
    expect(await passwordOf(user)).not.toEqual(NONE);
  });
});
