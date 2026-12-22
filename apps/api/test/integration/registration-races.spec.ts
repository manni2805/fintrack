import { ErrorCode, type RegistrationMode } from '@fintrack/shared';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PasswordHasher } from '../../src/auth/password/password-hasher.js';
import { HouseholdInvitationsService } from '../../src/households/household-invitations.service.js';
import { AdminTestApp } from './admin-support.js';
import { type RowLock, whileLocked } from './locks.js';
import { createAppInvitation, fetchCsrf, seedHousehold, withSession } from './support.js';

const SETTINGS_LOCK: RowLock = ['SELECT 1 FROM instance_settings WHERE id = 1 FOR UPDATE', []];

/** A sign-up that was let in must not finish once the administrator closed the way (ADR 0010). */
describe('a sign-up while the settings change', () => {
  const t = new AdminTestApp();
  let household: string;
  let count = 0;

  beforeAll(async () => {
    await t.start();
    household = await seedHousehold(t.app, { members: [{ userId: t.admin.id, role: 'admin' }] });
  });
  afterAll(() => t.app.close());

  const set = (mode: RegistrationMode, householdInviteSignup: boolean) =>
    t.dataSource.query(
      'UPDATE instance_settings SET registration_mode = $1, household_invite_signup = $2',
      [mode, householdInviteSignup],
    );
  const register = async (email: string, invitationToken?: string): Promise<Response> => {
    const ip = t.ip();
    return request(t.server)
      .post('/api/auth/register')
      .set(withSession(await fetchCsrf(t.server, { ip }), ip))
      .send({
        name: 'Lena Beispiel',
        email,
        password: 'ein langer Satz als Passwort',
        language: 'de',
        ...(invitationToken === undefined ? {} : { invitationToken }),
      });
  };
  const appToken = async () => (await createAppInvitation(t.app)).token;
  const householdToken = async () => {
    const issued = await t.app
      .get(HouseholdInvitationsService)
      .create(
        household,
        t.admin.id,
        { canEdit: false },
        { ip: '192.0.2.1', acceptLanguage: undefined },
      );
    return issued.invitation.link!.split('#token=')[1]!;
  };

  /** What lets the person in, and what takes it away. */
  const WAYS: [string, () => Promise<string | undefined>, Setting, Setting][] = [
    ['open to everybody', async () => undefined, ['open', false], ['invite', false]],
    ['an app invitation', appToken, ['invite', false], ['closed', true]],
    ['a household invitation', householdToken, ['closed', true], ['closed', false]],
  ];
  type Setting = [RegistrationMode, boolean];

  describe.each(WAYS)('with %s', (_, tokenOf, before, after) => {
    let email: string;
    let token: string | undefined;

    beforeEach(async () => {
      email = `racer-${(count += 1)}@example.test`;
      token = await tokenOf();
      await set(...before);
    });

    const expectRefused = async (response: Response) => {
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ErrorCode.REGISTRATION_CLOSED });
      expect(await t.dataSource.query('SELECT 1 FROM app_user WHERE email = $1', [email])).toEqual(
        [],
      );
      // Nothing of it is used up: once the way is open again, it works.
      await set(...before);
      expect((await register(email, token)).status).toBe(200);
    };

    it('is refused if they changed while the password was hashed', async () => {
      const hasher = t.app.get(PasswordHasher);
      const hash = hasher.hash.bind(hasher);
      const spy = vi.spyOn(hasher, 'hash').mockImplementationOnce(async (password) => {
        await set(...after);
        return hash(password);
      });
      try {
        await expectRefused(await register(email, token));
      } finally {
        spy.mockRestore();
      }
    });

    it('is refused if they changed while it waited for them', async () => {
      const [response] = await whileLocked(
        t.dataSource,
        SETTINGS_LOCK,
        [() => register(email, token)],
        (runner) =>
          runner.query(
            'UPDATE instance_settings SET registration_mode = $1, household_invite_signup = $2',
            after,
          ),
      );
      await expectRefused(response!);
    });
  });

  it('goes on if the change leaves the way open', async () => {
    const token = await appToken();
    await set('invite', false);
    const [response] = await whileLocked(
      t.dataSource,
      SETTINGS_LOCK,
      [() => register('racer-open@example.test', token)],
      (runner) => runner.query("UPDATE instance_settings SET registration_mode = 'open'"),
    );
    expect(response!.status).toBe(200);
  });
});
