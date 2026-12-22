import { CURRENT_PASSWORD_INCORRECT, ErrorCode, MFA_CODE_INVALID } from '@fintrack/shared';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PasswordResetLinks } from '../../src/auth/password/password-reset-links.js';

import { BackgroundTasks } from '../../src/common/background-tasks.js';
import { AdminTestApp } from './admin-support.js';
import { mailpitSmtp, mailsTo, waitForMail } from './mailpit.js';
import { type Authenticator, enrolAuthenticator } from './mfa-support.js';
import {
  type SeededUser,
  auditEvents,
  captureLogs,
  fetchCsrf,
  setDeactivated,
  withSession,
} from './support.js';

const DAY = 24 * 60 * 60 * 1000;
const LINK = /^https:\/\/fintrack\.test\/reset-password#token=([A-Za-z0-9_-]{43})$/;

/** What opens the way into an account or cannot be undone needs a proof (S32, B34, ADR 0030). */
describe('the password link and the second factor of a user', () => {
  const t = new AdminTestApp();
  let person: SeededUser;
  let proof: { currentPassword: string; code?: string };

  beforeAll(async () => {
    await t.start({ smtp: mailpitSmtp() });
    proof = { currentPassword: t.admin.password };
  });
  afterAll(() => t.app.close());

  beforeEach(async () => {
    t.clock.advance(15 * 60 * 1000);
    t.session = await t.signIn(t.admin);
    person = await t.newUser();
    await t.dataSource.query('DELETE FROM audit_event');
  });

  const settled = () => t.app.get(BackgroundTasks).drain();
  const links = () =>
    t.dataSource.query('SELECT origin FROM password_reset_token WHERE user_id = $1', [person.id]);
  const hasSecondFactor = async () =>
    (
      (await t.dataSource.query('SELECT 1 FROM user_totp WHERE user_id = $1', [
        person.id,
      ])) as unknown[]
    ).length === 1;
  const told = async () =>
    (
      (await t.dataSource.query('SELECT kind, params FROM notification WHERE user_id = $1', [
        person.id,
      ])) as { kind: string; params: unknown }[]
    ).map(({ kind, params }) => [kind, params]);
  const expectConflict = (response: Response, code: string) => {
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ code });
  };
  const event = (meta: Record<string, unknown>) => ({
    actor_user_id: t.admin.id,
    household_id: null,
    target_type: 'app_user',
    target_id: person.id,
    meta: { ip: expect.any(String), ...meta },
  });

  describe('password-reset-link', () => {
    const create = (body: Record<string, unknown> = proof) =>
      t.post(person.id, 'password-reset-link', body);

    it('answers a link that works once for 24 hours', async () => {
      const older = await t.app
        .get(PasswordResetLinks)
        .create({ userId: person.id, origin: 'admin' });
      await t.app.get(PasswordResetLinks).create({ userId: person.id, origin: 'self' });
      await t.dataSource.query('DELETE FROM audit_event');
      let response!: Response;
      const logs = await captureLogs(async () => {
        response = await create();
        await settled();
      });
      expect(response.status).toBe(201);
      expect(response.headers['cache-control']).toBe('no-store');
      const expiresAt = new Date(t.clock.now().getTime() + DAY);
      expect(response.body).toEqual({
        link: expect.stringMatching(LINK),
        expiresAt: expiresAt.toISOString(),
      });
      const token = LINK.exec((response.body as { link: string }).link)![1]!;
      expect(logs).not.toContain(token);
      expect(
        await t.dataSource.query(
          `SELECT user_id, origin, created_by, expires_at FROM password_reset_token
            WHERE token_hash = sha256($1)`,
          [Buffer.from(token)],
        ),
      ).toEqual([
        {
          user_id: person.id,
          origin: 'admin',
          created_by: t.admin.id,
          expires_at: expiresAt,
        },
      ]);
      // It replaces the older one of the administrator, not the one the person asked for.
      expect(await links()).toHaveLength(2);
      expect(await auditEvents(t.app, 'auth.password.resetLinkCreated')).toEqual([
        event({ origin: 'admin' }),
      ]);
      expect(await told()).toEqual([['admin', { event: 'passwordLinkCreated' }]]);

      const reset = async (link: string) =>
        request(t.server)
          .post('/api/auth/password/reset')
          .set(withSession(await fetchCsrf(t.server, { ip: t.ip() })))
          .send({ token: link.split('#token=')[1], password: 'a new and long passphrase' });
      expect((await reset(older.link)).status).toBe(404);
      expect((await reset((response.body as { link: string }).link)).status).toBe(204);
    });

    it('mails the person what happened, without the link', async () => {
      await t.dataSource.query(
        `UPDATE user_preferences SET language_code = 'de' WHERE user_id = $1`,
        [person.id],
      );
      const response = await create();
      await settled();
      const mail = await waitForMail(person.email);
      expect(mail.Subject).toBe(
        'FinTrack: Ein Link zum Zurücksetzen deines Passworts wurde erstellt',
      );
      expect(mail.Text).toContain('Dezember 2026');
      expect(mail.Text).not.toContain('token=');
      expect(mail.Text).not.toContain((response.body as { link: string }).link);
    });

    it.each([
      ['a deactivated account', ErrorCode.USER_DEACTIVATED, 'deactivated_at = now()'],
      [
        'an account without a password',
        ErrorCode.USER_HAS_NO_PASSWORD,
        'password_hash = NULL, password_pepper_id = NULL, password_changed_at = NULL',
      ],
    ])('refuses %s before the password and again under the locks', async (_, code, change) => {
      const authenticator = await enrolAdmin();
      const apply = () =>
        t.dataSource.query(`UPDATE app_user SET ${change} WHERE id = $1`, [person.id]);
      const withCode = { ...proof, code: authenticator.code() };
      expectConflict(await t.whileProving(apply, () => create(withCode)), code);
      expect(await auditEvents(t.app, 'admin.proof.failed')).toEqual([]);
      // Now it is known before the proof, so a wrong password is not even looked at.
      expectConflict(await create({ currentPassword: 'wrong' }), code);
      expect(await auditEvents(t.app, 'admin.proof.failed')).toEqual([]);
      expect(await links()).toEqual([]);
      expect(await told()).toEqual([]);
      // The code was not used up: it still works for another person.
      person = await t.newUser();
      expect((await create(withCode)).status).toBe(201);
      await removeAdminFactor();
    });
  });

  describe('mfa-reset', () => {
    const reset = (body: Record<string, unknown> = proof) => t.post(person.id, 'mfa-reset', body);

    it('removes the second factor, signs the person out and tells them', async () => {
      await t.signIn(person);
      await enrolAuthenticator(t.app, t.clock, person);
      const response = await reset();
      expect(response.status).toBe(204);
      expect(await hasSecondFactor()).toBe(false);
      expect(await t.sessionsOf(person.id)).toEqual([]);
      expect(await auditEvents(t.app, 'auth.mfa.reset')).toEqual([
        event({ origin: 'admin', endedSessions: 1 }),
      ]);
      expect(await told()).toEqual([['admin', { event: 'secondFactorReset' }]]);
      await settled();
      expect((await waitForMail(person.email)).Subject).toBe(
        'FinTrack: your two-factor sign-in was reset',
      );
      // Only the password is needed now.
      await t.signIn(person);
    });

    it('answers 409 without a second factor, before the password and under the locks', async () => {
      expectConflict(await reset({ currentPassword: 'wrong' }), ErrorCode.MFA_NOT_ENABLED);
      expect(await auditEvents(t.app, 'admin.proof.failed')).toEqual([]);
      await enrolAuthenticator(t.app, t.clock, person);
      const remove = () =>
        t.dataSource.query('DELETE FROM user_totp WHERE user_id = $1', [person.id]);
      expectConflict(await t.whileProving(remove, () => reset()), ErrorCode.MFA_NOT_ENABLED);
      expect(await told()).toEqual([]);
      await settled();
      expect(await mailsTo(person.email)).toEqual([]);
    });

    it('works for a deactivated account', async () => {
      await enrolAuthenticator(t.app, t.clock, person);
      await setDeactivated(t.dataSource, person.id);
      expect((await reset()).status).toBe(204);
    });
  });

  /** Gives the administrator a second factor; the session goes on, as after an enrolment. */
  const enrolAdmin = (): Promise<Authenticator> => enrolAuthenticator(t.app, t.clock, t.admin);
  const removeAdminFactor = async () => {
    await t.dataSource.query('DELETE FROM user_recovery_code WHERE user_id = $1', [t.admin.id]);
    await t.dataSource.query('DELETE FROM user_totp WHERE user_id = $1', [t.admin.id]);
  };

  describe.each([
    ['password-reset-link', 'passwordResetLink'],
    ['mfa-reset', 'mfaReset'],
  ])('the proof for %s', (action, name) => {
    beforeEach(() => enrolAuthenticator(t.app, t.clock, person));

    const send = (body: Record<string, unknown>) => t.post(person.id, action, body);
    const expectFieldError = (response: Response, field: string, code: string) => {
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: { [field]: { code } },
      });
    };
    const expectNothingDone = async () => {
      expect(await links()).toEqual([]);
      expect(await hasSecondFactor()).toBe(true);
      expect(await told()).toEqual([]);
    };
    const failure = (reason: string) => ({
      actor_user_id: null,
      household_id: null,
      target_type: 'app_user',
      target_id: person.id,
      meta: { ip: expect.any(String), reason, action: name },
    });

    it('needs the current password', async () => {
      expectFieldError(await send({}), 'currentPassword', 'IS_STRING');
      expectFieldError(await send({ ...proof, userId: person.id }), 'userId', 'UNKNOWN_FIELD');
      const wrong = await send({ currentPassword: person.password + ' wrong' });
      expectFieldError(wrong, 'currentPassword', CURRENT_PASSWORD_INCORRECT);
      expect(await auditEvents(t.app, 'admin.proof.failed')).toEqual([failure('wrong_password')]);
      await expectNothingDone();
    });

    it('needs a code of the administrator with a second factor', async () => {
      const authenticator = await enrolAdmin();
      expectFieldError(await send(proof), 'code', 'IS_STRING');
      const wrong = await send({ ...proof, code: authenticator.wrongCode() });
      expectFieldError(wrong, 'code', MFA_CODE_INVALID);
      expect(await auditEvents(t.app, 'admin.proof.failed')).toEqual([failure('wrong_code')]);
      await expectNothingDone();
      expect((await send({ ...proof, code: authenticator.code() })).status).toBeLessThan(300);
      await removeAdminFactor();
    });

    it('is refused if the session of the administrator ended meanwhile', async () => {
      const response = await t.whileProving(
        () => t.dataSource.query('DELETE FROM user_session WHERE user_id = $1', [t.admin.id]),
        () => send(proof),
      );
      expect(response.status).toBe(401);
      await expectNothingDone();
    });

    it('is refused if the role moved while the password was checked', async () => {
      const next = await t.newUser('next');
      const move = (id: string) =>
        t.dataSource.query('UPDATE instance_settings SET admin_user_id = $1', [id]);
      const response = await t.whileProving(
        () => move(next.id),
        () => send(proof),
      );
      await move(t.admin.id);
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ErrorCode.FORBIDDEN });
      await expectNothingDone();
    });
  });
});

describe('a mail server that does not answer', () => {
  const t = new AdminTestApp();

  // Nothing listens on this port.
  beforeAll(() => t.start({ smtp: mailpitSmtp({ host: '127.0.0.1', port: 1 }) }));
  afterAll(() => t.app.close());

  it('changes nothing but the log', async () => {
    const person = await t.newUser();
    await enrolAuthenticator(t.app, t.clock, person);
    let status = 0;
    const logs = await captureLogs(async () => {
      const body = { currentPassword: t.admin.password };
      status = (await t.post(person.id, 'mfa-reset', body)).status;
      await t.app.get(BackgroundTasks).drain();
    });
    expect(status).toBe(204);
    expect(logs).toContain('Mail delivery failed');
    expect(logs).toContain('adminNotice');
    expect(logs).not.toContain(person.email);
    expect(
      await t.dataSource.query('SELECT 1 FROM notification WHERE user_id = $1', [person.id]),
    ).toHaveLength(1);
  });
});

describe('the same without mail', () => {
  const t = new AdminTestApp();

  beforeAll(() => t.start());
  afterAll(() => t.app.close());

  it('creates the link and tells the person in the app only', async () => {
    const person = await t.newUser();
    let status = 0;
    const logs = await captureLogs(async () => {
      const body = { currentPassword: t.admin.password };
      status = (await t.post(person.id, 'password-reset-link', body)).status;
      await t.app.get(BackgroundTasks).drain();
    });
    expect(status).toBe(201);
    expect(logs).not.toContain('Background task failed');
    expect(
      await t.dataSource.query('SELECT 1 FROM notification WHERE user_id = $1', [person.id]),
    ).toHaveLength(1);
  });
});
