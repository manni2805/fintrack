import { ErrorCode } from '@fintrack/shared';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { describeAdminAccess } from './admin-access-tests.js';
import { AdminTestApp } from './admin-support.js';
import { mailpitSmtp, mailsTo, waitForMails } from './mailpit.js';
import { auditEvents, captureLogs, withSession } from './support.js';

const PATH = '/api/admin/test-mail';
const HOUR = 60 * 60 * 1000;
const SEND = { method: 'post', path: PATH } as const;

const setLanguage = (t: AdminTestApp, language: string | null) =>
  t.dataSource.query('UPDATE user_preferences SET language_code = $2 WHERE user_id = $1', [
    t.admin.id,
    language,
  ]);
const tested = (t: AdminTestApp) => auditEvents(t.app, 'admin.mail.tested');

/** The test mail of the status (S34, ADR 0030). */
describe('the test mail', () => {
  const t = new AdminTestApp();

  beforeAll(() => t.start({ smtp: mailpitSmtp() }));
  afterAll(() => t.app.close());
  beforeEach(async () => {
    await t.dataSource.query('DELETE FROM rate_limit_counter');
    await t.dataSource.query('DELETE FROM audit_event');
  });

  it.each([
    [
      'de',
      'Test-Mail von FinTrack',
      'Der Mailversand funktioniert. Diese Nachricht hast du in der Administration angefordert.',
    ],
    [
      'en',
      'Test mail from FinTrack',
      'Sending mail works. You asked for this message in the administration.',
    ],
  ])('goes to the administrator, in %s', async (language, subject, text) => {
    await setLanguage(t, language);
    const before = (await mailsTo(t.admin.email)).length;
    let response: Response | undefined;
    const logs = await captureLogs(async () => {
      response = await t.call(SEND);
    });
    expect(response?.status).toBe(204);
    expect(response?.headers['cache-control']).toBe('no-store');
    const mail = (await waitForMails(t.admin.email, before + 1)).at(-1);
    expect(mail).toMatchObject({
      Subject: subject,
      To: [{ Address: t.admin.email }],
      From: { Address: 'fintrack@example.test' },
    });
    expect(mail?.Cc ?? []).toEqual([]);
    expect(mail?.Bcc ?? []).toEqual([]);
    expect(mail?.Text.trim()).toBe(text);
    expect(await tested(t)).toEqual([
      {
        actor_user_id: t.admin.id,
        household_id: null,
        target_type: null,
        target_id: null,
        meta: { ip: expect.any(String) },
      },
    ]);
    expect(logs).not.toContain(t.admin.email);
  });

  it('is in the language of the browser if none is stored', async () => {
    await setLanguage(t, null);
    const before = (await mailsTo(t.admin.email)).length;
    const response = await request(t.server)
      .post(PATH)
      .set({ ...withSession(t.session), 'Accept-Language': 'de-DE,en;q=0.5' });
    expect(response.status).toBe(204);
    expect((await waitForMails(t.admin.email, before + 1)).at(-1)?.Subject).toBe(
      'Test-Mail von FinTrack',
    );
  });

  it('goes nowhere else, whatever the request says', async () => {
    const elsewhere = `elsewhere-${t.admin.email}`;
    await t.call({ ...SEND, body: { email: elsewhere, to: elsewhere, text: 'Hello' } });
    expect(await mailsTo(elsewhere)).toEqual([]);
  });

  it('can be sent 5 times an hour', async () => {
    const before = (await mailsTo(t.admin.email)).length;
    for (let sent = 0; sent < 5; sent += 1) expect((await t.call(SEND)).status).toBe(204);
    const refused = await t.call(SEND);
    expect(refused.status).toBe(429);
    expect(refused.body).toMatchObject({ code: ErrorCode.RATE_LIMITED });
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    expect(await waitForMails(t.admin.email, before + 5)).toHaveLength(before + 5);
    expect(await tested(t)).toHaveLength(5);
    t.clock.advance(HOUR);
    expect((await t.call(SEND)).status).toBe(204);
    t.clock.advance(-HOUR);
  });

  describeAdminAccess(t, 'send it', () => SEND);
});

describe('a test mail that the mail server does not take', () => {
  const t = new AdminTestApp();

  // Mailpit offers no STARTTLS, so every delivery fails.
  beforeAll(() => t.start({ smtp: mailpitSmtp({ tlsMode: 'starttls' }) }));
  afterAll(() => t.app.close());

  it('answers 503 without the cause, is not recorded, and counts', async () => {
    let response: Response | undefined;
    const logs = await captureLogs(async () => {
      response = await t.call(SEND);
    });
    expect(response?.status).toBe(503);
    expect(response?.body).toMatchObject({ code: ErrorCode.MAIL_DELIVERY_FAILED });
    expect(response?.text).not.toContain('STARTTLS');
    expect(logs).toContain('Mail delivery failed');
    expect(logs).toMatch(/"errorCode":"E[A-Z]+"/);
    expect(logs).not.toContain(t.admin.email);
    for (let failed = 1; failed < 5; failed += 1) expect((await t.call(SEND)).status).toBe(503);
    expect((await t.call(SEND)).status).toBe(429);
    expect(await tested(t)).toEqual([]);
  });
});

describe('a test mail without a mail server', () => {
  const t = new AdminTestApp();

  beforeAll(() => t.start());
  afterAll(() => t.app.close());

  it('answers 409 MAIL_DISABLED', async () => {
    const response = await t.call(SEND);
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ code: 'MAIL_DISABLED' });
    expect(await tested(t)).toEqual([]);
  });
});
