import { APP_INVITATION_NOTE_MAX_LENGTH, ErrorCode } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { describeAdminAccess } from './admin-access-tests.js';
import { AdminTestApp } from './admin-support.js';
import {
  BLANK_OR_INVISIBLE_EMAILS,
  auditEvents,
  captureLogs,
  createAppInvitation,
  fetchCsrf,
  seedHousehold,
  withSession,
} from './support.js';

const PATH = '/api/admin/invitations';
const DAY = 24 * 60 * 60 * 1000;
const NOTE = 'Für Kunigunde';

interface Created {
  id: string;
  link: string;
  expiresAt: string;
}

/** The invitations to this instance (S33, B35, ADR 0010). */
describe('the app invitations of the administrator', () => {
  const t = new AdminTestApp();

  beforeAll(() => t.start());
  afterAll(() => t.app.close());

  beforeEach(async () => {
    // Every test starts with a new window of the limit.
    t.clock.advance(15 * 60 * 1000);
    await t.dataSource.query("UPDATE instance_settings SET registration_mode = 'invite'");
    await t.dataSource.query('DELETE FROM app_invitation');
    await t.dataSource.query('DELETE FROM audit_event');
  });

  const list = async () => {
    const response = await t.call({ method: 'get', path: PATH });
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    return response;
  };
  const send = (body: Record<string, unknown> = {}) => t.call({ method: 'post', path: PATH, body });
  const create = async (body: Record<string, unknown> = {}) => {
    const response = await send(body);
    expect(response.status).toBe(201);
    return response.body as Created;
  };
  const tokenOf = ({ link }: Created) => link.split('#token=')[1]!;
  const rows = () => t.dataSource.query('SELECT * FROM app_invitation') as Promise<unknown[]>;
  const publicPost = async (path: string, body: Record<string, unknown>) => {
    const ip = t.ip();
    return request(t.server)
      .post(path)
      .set(withSession(await fetchCsrf(t.server, { ip }), ip))
      .send(body);
  };
  const register = (email: string, invitationToken: string) =>
    publicPost('/api/auth/register', {
      name: 'Lena Beispiel',
      email,
      password: 'ein langer Satz als Passwort',
      language: 'de',
      invitationToken,
    });

  describe('creating one', () => {
    it('answers with a link that works for one account, and is recorded without the address', async () => {
      const response = await send({ note: `  ${NOTE} `, email: ' Lena@Example.test ' });
      expect(response.status).toBe(201);
      expect(response.headers['cache-control']).toBe('no-store');
      const created = response.body as Created;
      const expiresAt = new Date(t.clock.now().getTime() + 7 * DAY);
      expect(created).toEqual({
        id: expect.any(String),
        link: expect.stringMatching(/^https:\/\/fintrack\.test\/invitation#token=[\w-]{43}$/),
        expiresAt: expiresAt.toISOString(),
      });
      expect(await rows()).toEqual([
        expect.objectContaining({
          id: created.id,
          note: NOTE,
          email: 'Lena@Example.test',
          created_by: t.admin.id,
          created_at: t.clock.now(),
          expires_at: expiresAt,
        }),
      ]);
      expect(await auditEvents(t.app, 'invitation.app.created')).toEqual([
        {
          actor_user_id: t.admin.id,
          household_id: null,
          target_type: 'app_invitation',
          target_id: created.id,
          meta: { origin: 'admin', boundToEmail: true, ip: expect.any(String) },
        },
      ]);

      const other = await register('somebody-else@example.test', tokenOf(created));
      expect(other.body).toMatchObject({ code: ErrorCode.INVITATION_EMAIL_MISMATCH });
      expect((await register('lena@example.test', tokenOf(created))).status).toBe(200);
      expect((await list()).body).toEqual([]);
    });

    it.each([
      ['no field', {}],
      ['an empty note', { note: '' }],
      ['a blank note', { note: '   ' }],
    ])('needs no note and no address: %s', async (_, body) => {
      await create(body);
      expect(await rows()).toEqual([expect.objectContaining({ note: null, email: null })]);
    });

    it('takes a note of 60 characters, however many bytes they have', async () => {
      const note = '🎉'.repeat(APP_INVITATION_NOTE_MAX_LENGTH);
      await create({ note });
      expect(await rows()).toEqual([expect.objectContaining({ note })]);
    });

    it.each<[string, Record<string, unknown>, Record<string, string>]>([
      ['a longer note', { note: 'n'.repeat(61) }, { note: 'MAX_LENGTH' }],
      ['a note of two lines', { note: 'Lena\nBeispiel' }, { note: 'MATCHES' }],
      ['a note with NUL', { note: 'Lena\u0000' }, { note: 'MATCHES' }],
      ['a note that is no text', { note: 7 }, { note: 'IS_STRING' }],
      ['an invalid address', { email: 'lena' }, { email: 'IS_EMAIL' }],
      ...(BLANK_OR_INVISIBLE_EMAILS.map((email): [string, object, Record<string, string>] => [
        `the address ${JSON.stringify(email)}`,
        { email },
        { email: 'IS_EMAIL' },
      ]) as [string, Record<string, unknown>, Record<string, string>][]),
      ['another field', { expiresAt: '2099-01-01' }, { expiresAt: 'UNKNOWN_FIELD' }],
    ])('refuses %s', async (_, body, errors) => {
      const response = await send(body);
      expect(response.status).toBe(400);
      const problem = response.body as { code: string; errors: Record<string, { code: string }> };
      expect(problem.code).toBe(ErrorCode.VALIDATION_FAILED);
      expect(
        Object.fromEntries(Object.entries(problem.errors).map(([key, { code }]) => [key, code])),
      ).toEqual(errors);
      expect(await rows()).toEqual([]);
    });

    it('does not tell that an address has an account', async () => {
      const person = await t.newUser();
      await create({ email: person.email });
    });

    it.each(['open', 'invite', 'closed'])('works in the mode %s', async (mode) => {
      await t.dataSource.query('UPDATE instance_settings SET registration_mode = $1', [mode]);
      const created = await create();
      const signUp = await register(`mode-${mode}@example.test`, tokenOf(created));
      expect(signUp.status).toBe(mode === 'closed' ? 403 : 200);
    });

    it('is possible 20 times in 15 minutes, apart from the invitations to households', async () => {
      for (let index = 0; index < 20; index += 1) await create();
      const refused = await send();
      expect(refused.status).toBe(429);
      expect(refused.body).toMatchObject({ code: ErrorCode.RATE_LIMITED });
      expect(refused.headers['retry-after']).toBeDefined();
      expect(await rows()).toHaveLength(20);
      expect(await auditEvents(t.app, 'rateLimit.exceeded')).toEqual([
        expect.objectContaining({
          meta: { limiter: 'adminInvitation.account', ip: expect.any(String) },
        }),
      ]);
      const householdId = await seedHousehold(t.app, {
        members: [{ userId: t.admin.id, role: 'admin' }],
      });
      const household = await t.call({
        method: 'post',
        path: `/api/households/${householdId}/invitations`,
        body: { canEdit: false },
      });
      expect(household.status).toBe(201);
      t.clock.advance(15 * 60 * 1000);
      await create();
    });
  });

  describe('the note', () => {
    it('is neither in the preview nor in the log', async () => {
      let preview = '';
      const logs = await captureLogs(async () => {
        const created = await create({ note: NOTE, email: 'secret-invitee@example.test' });
        const response = await publicPost('/api/invitations/preview', { token: tokenOf(created) });
        expect(response.status).toBe(200);
        preview = response.text;
        await list();
      });
      for (const text of [preview, logs]) {
        expect(text).not.toContain('Kunigunde');
        expect(text).not.toContain('secret-invitee');
      }
      expect(JSON.stringify(await t.dataSource.query('SELECT * FROM audit_event'))).not.toContain(
        'Kunigunde',
      );
    });

    it('is not in the log of an error, whose message quotes the row', async () => {
      await t.dataSource.query(
        'ALTER TABLE app_invitation ADD CONSTRAINT ck_test_refuses_all CHECK (note IS NULL)',
      );
      try {
        const logs = await captureLogs(async () => {
          expect((await send({ note: NOTE })).status).toBe(500);
        });
        expect(logs).toContain('23514');
        expect(logs).not.toContain('Kunigunde');
      } finally {
        await t.dataSource.query('ALTER TABLE app_invitation DROP CONSTRAINT ck_test_refuses_all');
      }
    });
  });

  describe('the list', () => {
    it('has the open ones, newest first, and never a link', async () => {
      const cli = await createAppInvitation(t.app, 'cli@example.test');
      const cliAt = t.clock.now();
      t.clock.advance(1000);
      const own = await create({ note: NOTE });
      const response = await list();
      expect(response.body).toEqual([
        {
          id: own.id,
          note: NOTE,
          email: null,
          createdAt: t.clock.now().toISOString(),
          expiresAt: own.expiresAt,
        },
        {
          id: cli.id,
          note: null,
          email: 'cli@example.test',
          createdAt: cliAt.toISOString(),
          expiresAt: new Date(cliAt.getTime() + 7 * DAY).toISOString(),
        },
      ]);
      expect(response.text).not.toContain(cli.token);
      expect(response.text).not.toContain(tokenOf(own));
    });

    it('leaves out used, withdrawn and expired ones', async () => {
      const used = await create({ note: 'used' });
      expect((await register('used@example.test', tokenOf(used))).status).toBe(200);
      const withdrawn = await create({ note: 'withdrawn' });
      await t.dataSource.query('UPDATE app_invitation SET revoked_at = $2 WHERE id = $1', [
        withdrawn.id,
        t.clock.now(),
      ]);
      const expired = await create({ note: 'expired' });
      await t.dataSource.query('UPDATE app_invitation SET expires_at = $2 WHERE id = $1', [
        expired.id,
        new Date(t.clock.now().getTime() + 1000),
      ]);
      t.clock.advance(1000);
      const open = await create({ note: 'open' });
      expect(((await list()).body as Created[]).map(({ id }) => id)).toEqual([open.id]);
    });

    it('keeps them while sign-up is closed', async () => {
      const { id } = await create();
      await t.call({
        method: 'patch',
        path: '/api/admin/registration',
        body: { registrationMode: 'closed' },
      });
      expect((await list()).body).toEqual([expect.objectContaining({ id })]);
    });
  });

  describeAdminAccess(t, 'see them', () => ({ method: 'get', path: PATH }));
  describeAdminAccess(t, 'create one', () => ({ method: 'post', path: PATH, body: {} }));
});
