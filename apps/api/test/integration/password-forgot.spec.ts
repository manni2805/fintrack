import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PasswordResetLinks } from '../../src/auth/password/password-reset-links.js';
import { BackgroundTasks } from '../../src/common/background-tasks.js';
import { linkToken, mailpitSmtp, mailsTo, waitForMail, waitForMails } from './mailpit.js';
import {
  TestClock,
  auditEvents,
  captureLogs,
  BLANK_OR_INVISIBLE_EMAILS,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedUser,
  testConfig,
  withSession,
} from './support.js';

const MINUTE = 60 * 1000;
const NEW_PASSWORD = 'a brand new and long passphrase';

let ipCounter = 0;
const clientIp = () => `198.51.100.${++ipCounter}`;

/** `POST /api/auth/password/forgot` like the web app: pre-session, then the request. */
async function forgot(
  server: App,
  email: unknown,
  options: { ip?: string; acceptLanguage?: string } = {},
): Promise<request.Response> {
  const ip = options.ip ?? clientIp();
  const pre = await fetchCsrf(server, { ip });
  let call = request(server).post('/api/auth/password/forgot').set(withSession(pre, ip));
  if (options.acceptLanguage !== undefined)
    call = call.set('Accept-Language', options.acceptLanguage);
  return call.send({ email });
}

describe('password reset by mail (A04, ADR 0001, ADR 0012)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  const clock = new TestClock(new Date('2026-12-12T09:00:00.000Z'));

  beforeAll(async () => {
    const config = testConfig(await createTestDatabase(), { smtp: mailpitSmtp() });
    app = await createTestApp(config, [], { clock });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  /** Waits until the work after the response (lookup, link, mail) is done. */
  const settled = () => app.get(BackgroundTasks).drain();

  const setLanguage = (userId: string, language: string | null) =>
    dataSource.query('UPDATE user_preferences SET language_code = $2 WHERE user_id = $1', [
      userId,
      language,
    ]);

  const reset = async (token: string) => {
    const ip = clientIp();
    const pre = await fetchCsrf(server, { ip });
    return request(server)
      .post('/api/auth/password/reset')
      .set(withSession(pre, ip))
      .send({ token, password: NEW_PASSWORD });
  };

  it('mails a 30-minute link in the recipient’s language to the stored address', async () => {
    const user = await seedUser(app, { email: 'Forgot.Known@example.test' });
    await setLanguage(user.id, 'de');

    const response = await forgot(server, ' forgot.known@EXAMPLE.test ', {
      ip: '198.51.100.200',
      acceptLanguage: 'en-GB',
    });
    expect(response.status).toBe(204);
    expect(response.text).toBe('');
    await settled();

    const message = await waitForMail('Forgot.Known@example.test');
    expect(message.To).toEqual([{ Name: '', Address: 'Forgot.Known@example.test' }]);
    expect(message.Subject).toBe('FinTrack: Passwort zurücksetzen');
    expect(message.Text).toContain('Der Link gilt 30 Minuten');
    const token = linkToken(message, 'reset-password');

    const [row] = (await dataSource.query(
      'SELECT origin, expires_at - created_at AS lifetime FROM password_reset_token WHERE user_id = $1',
      [user.id],
    )) as { origin: string; lifetime: { minutes: number } }[];
    expect(row).toEqual({ origin: 'self', lifetime: { minutes: 30 } });

    expect(await auditEvents(app, 'auth.password.resetRequested')).toContainEqual({
      actor_user_id: null,
      household_id: null,
      target_type: 'app_user',
      target_id: user.id,
      meta: { ip: '198.51.100.200', accountFound: true },
    });
    const created = await auditEvents(app, 'auth.password.resetLinkCreated');
    expect(created).toContainEqual(
      expect.objectContaining({ target_id: user.id, meta: { origin: 'self' } }),
    );

    expect((await reset(token)).status).toBe(204);
  });

  it('answers an unknown address exactly like a known one and sends nothing', async () => {
    await seedUser(app, { email: 'forgot.same@example.test' });
    const known = await forgot(server, 'forgot.same@example.test');
    const unknown = await forgot(server, 'forgot.nobody@example.test', { ip: '198.51.100.201' });
    await settled();

    expect(unknown.status).toBe(known.status);
    expect(unknown.text).toBe(known.text);
    const headers = (response: request.Response) =>
      Object.keys(response.headers)
        .filter((name) => name !== 'date')
        .sort();
    expect(headers(unknown)).toEqual(headers(known));
    expect(unknown.headers['content-length']).toBe(known.headers['content-length']);

    await waitForMail('forgot.same@example.test');
    expect(await mailsTo('forgot.nobody@example.test')).toHaveLength(0);
    expect(await auditEvents(app, 'auth.password.resetRequested')).toContainEqual({
      actor_user_id: null,
      household_id: null,
      target_type: null,
      target_id: null,
      meta: { ip: '198.51.100.201', accountFound: false },
    });
  });

  it('takes Accept-Language, then English, for an account without a language', async () => {
    await seedUser(app, { email: 'forgot.lang-de@example.test' });
    await seedUser(app, { email: 'forgot.lang-en@example.test' });
    await forgot(server, 'forgot.lang-de@example.test', { acceptLanguage: 'de-DE,de;q=0.9' });
    await forgot(server, 'forgot.lang-en@example.test', { acceptLanguage: 'fr-FR' });
    await settled();
    expect((await waitForMail('forgot.lang-de@example.test')).Subject).toBe(
      'FinTrack: Passwort zurücksetzen',
    );
    expect((await waitForMail('forgot.lang-en@example.test')).Subject).toBe(
      'FinTrack: reset your password',
    );
  });

  it('replaces the older unused link with a new request', async () => {
    const user = await seedUser(app, { email: 'forgot.twice@example.test' });
    await forgot(server, user.email);
    await settled();
    await forgot(server, user.email);
    await settled();
    const [first, second] = await waitForMails(user.email, 2);
    const older = linkToken(first!, 'reset-password');
    const newer = linkToken(second!, 'reset-password');
    expect(newer).not.toBe(older);

    const refused = await reset(older);
    expect(refused.status).toBe(404);
    expect(refused.body).toMatchObject({ code: ErrorCode.RESET_TOKEN_INVALID });
    expect((await reset(newer)).status).toBe(204);
  });

  it('verifies the address when the mailed link is used, but not with an admin link', async () => {
    const verifiedAt = async (userId: string) => {
      const [row] = (await app
        .get(DataSource)
        .query('SELECT email_verified_at FROM app_user WHERE id = $1', [userId])) as {
        email_verified_at: Date | null;
      }[];
      return row?.email_verified_at ?? null;
    };
    const mailed = await seedUser(app, { email: 'forgot.verify-mail@example.test' });
    await forgot(server, mailed.email);
    await settled();
    expect(await verifiedAt(mailed.id)).toBeNull();
    expect((await reset(linkToken(await waitForMail(mailed.email), 'reset-password'))).status).toBe(
      204,
    );
    expect(await verifiedAt(mailed.id)).toEqual(clock.now());

    const issued = await seedUser(app, { email: 'forgot.verify-admin@example.test' });
    const { link } = await app
      .get(PasswordResetLinks)
      .create({ userId: issued.id, origin: 'admin' });
    expect((await reset(link.split('#token=')[1]!)).status).toBe(204);
    expect(await verifiedAt(issued.id)).toBeNull();
  });

  it('never replaces a link the admin or the CLI made; using either link ends both', async () => {
    for (const useAdminLink of [true, false]) {
      const user = await seedUser(app, { email: `forgot.admin-${useAdminLink}@example.test` });
      const { link } = await app
        .get(PasswordResetLinks)
        .create({ userId: user.id, origin: 'admin' });
      const adminToken = link.split('#token=')[1]!;
      await forgot(server, user.email);
      await settled();
      const mailedToken = linkToken(await waitForMail(user.email), 'reset-password');

      const [first, second] = useAdminLink ? [adminToken, mailedToken] : [mailedToken, adminToken];
      expect((await reset(first)).status).toBe(204);
      const refused = await reset(second);
      expect(refused.status).toBe(404);
      expect(refused.body).toMatchObject({ code: ErrorCode.RESET_TOKEN_INVALID });
    }
  });

  it('lets the mailed link expire after 30 minutes', async () => {
    const user = await seedUser(app, { email: 'forgot.expired@example.test' });
    await forgot(server, user.email);
    await settled();
    const token = linkToken(await waitForMail(user.email), 'reset-password');
    clock.advance(30 * MINUTE);
    expect((await reset(token)).status).toBe(404);
  });

  it('limits requests per address to 3 an hour, for unknown addresses too', async () => {
    for (const email of ['forgot.limit@example.test', 'forgot.limit-unknown@example.test']) {
      if (email === 'forgot.limit@example.test') await seedUser(app, { email });
      const statuses: number[] = [];
      for (let attempt = 0; attempt < 4; attempt++) {
        statuses.push((await forgot(server, email.toUpperCase())).status);
      }
      expect(statuses).toEqual([204, 204, 204, 429]);
    }
    await settled();
    expect(await mailsTo('forgot.limit@example.test')).toHaveLength(3);
  });

  it('limits requests per client address to 10 per 15 minutes', async () => {
    const ip = '198.51.100.250';
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 10; attempt++) {
      statuses.push((await forgot(server, `forgot.ip${attempt}@example.test`, { ip })).status);
    }
    await settled();
    expect(statuses.every((status) => status === 204)).toBe(true);
    const refused = await forgot(server, 'forgot.ip-last@example.test', { ip });
    expect(refused.status).toBe(429);
    expect(refused.body).toMatchObject({ code: ErrorCode.RATE_LIMITED });
    expect(refused.headers['retry-after']).toMatch(/^\d+$/);
  });

  it('answers 403 CSRF_INVALID without the token of a pre-session and sends nothing', async () => {
    await seedUser(app, { email: 'forgot.csrf@example.test' });
    const ip = clientIp();
    const pre = await fetchCsrf(server, { ip });
    const withoutToken = withSession(pre, ip);
    delete withoutToken['X-CSRF-Token'];
    const response = await request(server)
      .post('/api/auth/password/forgot')
      .set(withoutToken)
      .send({ email: 'forgot.csrf@example.test' });
    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
    await settled();
    expect(await mailsTo('forgot.csrf@example.test')).toHaveLength(0);
  });

  it.each(['not-an-address', 'erika\u0000@example.org', ...BLANK_OR_INVISIBLE_EMAILS])(
    'refuses %j',
    async (email) => {
      const response = await forgot(server, email);
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: { email: { code: 'IS_EMAIL' } },
      });
    },
  );
});

describe('password reset by mail when delivery fails', () => {
  it('still answers 204 and logs the failure without the address or the link', async () => {
    const config = testConfig(await createTestDatabase(), {
      // Mailpit offers no STARTTLS, so every delivery fails.
      smtp: mailpitSmtp({ tlsMode: 'starttls' }),
    });
    const app = await createTestApp(config);
    try {
      const server = app.getHttpServer() as App;
      await seedUser(app, { email: 'forgot.failing@example.test' });
      let status = 0;
      const logs = await captureLogs(async () => {
        status = (await forgot(server, 'forgot.failing@example.test')).status;
        await app.get(BackgroundTasks).drain();
      });
      expect(status).toBe(204);
      expect(logs).toContain('Mail delivery failed');
      expect(logs).not.toContain('forgot.failing');
      expect(logs).not.toContain('token=');
    } finally {
      await app.close();
    }
  });
});

describe('password reset by mail without SMTP (ADR 0001)', () => {
  let app: NestExpressApplication;
  let server: App;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()));
    server = app.getHttpServer() as App;
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 400 with the field error MAIL_DISABLED and creates no link', async () => {
    const user = await seedUser(app, { email: 'forgot.nomail@example.test' });
    const response = await forgot(server, user.email);
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      code: ErrorCode.VALIDATION_FAILED,
      errors: { email: { code: 'MAIL_DISABLED' } },
    });
    await app.get(BackgroundTasks).drain();
    const rows = await app
      .get(DataSource)
      .query('SELECT 1 FROM password_reset_token WHERE user_id = $1', [user.id]);
    expect(rows).toHaveLength(0);
    expect(await mailsTo(user.email)).toHaveLength(0);
  });

  it('answers the same for an unknown address', async () => {
    const response = await forgot(server, 'forgot.nomail-unknown@example.test');
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ errors: { email: { code: 'MAIL_DISABLED' } } });
  });
});
