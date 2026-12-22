import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PasswordHasher } from '../../src/auth/password/password-hasher.js';
import {
  AccountDeactivatedError,
  PasswordResetLinks,
} from '../../src/auth/password/password-reset-links.js';
import { runCli } from '../../src/cli/run-cli.js';
import { BackgroundTasks } from '../../src/common/background-tasks.js';
import type { DatabaseConfig } from '../../src/config/app-config.js';
import { whileLocked } from './locks.js';
import { mailpitSmtp, mailsTo } from './mailpit.js';
import { enrolAuthenticator } from './mfa-support.js';
import {
  APP_ORIGIN,
  type SeededUser,
  TestClock,
  auditEvents,
  captureLogs,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedUser,
  setDeactivated,
  testConfig,
  withSession,
} from './support.js';

let ipCounter = 0;
const clientIp = () => `198.51.100.${++ipCounter}`;

describe('reset links and a deactivated account (ADR 0030)', () => {
  const clock = new TestClock(new Date('2026-12-22T09:00:00.000Z'));
  let database: DatabaseConfig;
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let user: SeededUser;
  let counter = 0;

  beforeAll(async () => {
    database = await createTestDatabase();
    app = await createTestApp(testConfig(database, { smtp: mailpitSmtp() }), [], { clock });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
  });

  beforeEach(async () => {
    counter += 1;
    user = await seedUser(app, { email: `deactivated-link-${counter}@example.test` });
    await dataSource.query('DELETE FROM audit_event');
  });

  afterAll(async () => {
    await app.close();
  });

  const links = () => app.get(PasswordResetLinks);
  const storedLinks = () =>
    dataSource.query('SELECT 1 FROM password_reset_token WHERE user_id = $1', [user.id]);
  const post = async (path: string, body: Record<string, unknown>) =>
    request(server)
      .post(path)
      .set(withSession(await fetchCsrf(server, { ip: clientIp() })))
      .send(body);
  const reset = (link: string) =>
    post('/api/auth/password/reset', {
      token: link.split('#token=')[1]!,
      password: 'a brand new and long passphrase',
    });
  const expectLinkRefused = (response: request.Response) => {
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: ErrorCode.RESET_TOKEN_INVALID });
  };
  const cli = async (...argv: string[]) => {
    const out: string[] = [];
    const err: string[] = [];
    const code = await runCli(argv, () => ({ database, appOrigin: APP_ORIGIN, clock }), {
      out: (text) => out.push(text),
      err: (text) => err.push(text),
    });
    return { code, out, err };
  };

  it('makes no link for “Forgot password” and sends no mail', async () => {
    await setDeactivated(dataSource, user.id);
    expect((await post('/api/auth/password/forgot', { email: user.email })).status).toBe(204);
    await app.get(BackgroundTasks).drain();
    expect(await storedLinks()).toEqual([]);
    expect(await mailsTo(user.email)).toEqual([]);
    expect(await auditEvents(app, 'auth.password.resetRequested')).toEqual([
      expect.objectContaining({
        target_id: user.id,
        meta: { ip: expect.any(String), accountFound: true, refused: 'deactivated' },
      }),
    ]);
  });

  it.each(['self', 'admin', 'cli'] as const)('makes no link of origin %s', async (origin) => {
    await setDeactivated(dataSource, user.id);
    await expect(links().create({ userId: user.id, origin })).rejects.toBeInstanceOf(
      AccountDeactivatedError,
    );
    expect(await storedLinks()).toEqual([]);
    expect(await auditEvents(app, 'auth.password.resetLinkCreated')).toEqual([]);
  });

  it('makes no link if the account is deactivated at the same moment', async () => {
    const logs = await captureLogs(async () => {
      const [response] = await whileLocked(
        dataSource,
        ['UPDATE app_user SET deactivated_at = now() WHERE id = $1', [user.id]],
        [
          async () => {
            const answer = await post('/api/auth/password/forgot', { email: user.email });
            await app.get(BackgroundTasks).drain();
            return answer;
          },
        ],
      );
      expect(response?.status).toBe(204);
    });
    expect(logs).not.toContain('AccountDeactivatedError');
    expect(await storedLinks()).toEqual([]);
    expect(await mailsTo(user.email)).toEqual([]);
  });

  it('refuses a link that is still there like an unknown one', async () => {
    const { link } = await links().create({ userId: user.id, origin: 'admin' });
    await setDeactivated(dataSource, user.id);
    expectLinkRefused(await reset(link));
    await setDeactivated(dataSource, user.id, false);
    expect((await reset(link)).status).toBe(204);
  });

  it('refuses a link if the account is deactivated while the password is hashed', async () => {
    const { link } = await links().create({ userId: user.id, origin: 'admin' });
    const hasher = app.get(PasswordHasher);
    const hash = hasher.hash.bind(hasher);
    const spy = vi.spyOn(hasher, 'hash').mockImplementationOnce(async (password) => {
      await setDeactivated(dataSource, user.id);
      return hash(password);
    });
    expectLinkRefused(await reset(link));
    spy.mockRestore();
    expect(await auditEvents(app, 'auth.password.reset')).toEqual([]);
  });

  it('makes reset-link in the CLI say why there is no link', async () => {
    await setDeactivated(dataSource, user.id);
    expect(await cli('reset-link', user.email)).toEqual({
      code: 1,
      out: [],
      err: [
        'This account is deactivated, so it cannot sign in. The administrator can activate it in FinTrack. No link was created.',
      ],
    });
    expect(await storedLinks()).toEqual([]);
  });

  it('lets mfa-reset in the CLI work as before', async () => {
    await enrolAuthenticator(app, clock, user);
    await setDeactivated(dataSource, user.id);
    expect((await cli('mfa-reset', user.email)).code).toBe(0);
  });
});
