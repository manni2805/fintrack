import { CURRENT_PASSWORD_INCORRECT, ErrorCode, MFA_CODE_INVALID } from '@fintrack/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BackgroundTasks } from '../../src/common/background-tasks.js';
import { AdminTestApp } from './admin-support.js';
import { mailpitSmtp, mailsTo } from './mailpit.js';
import { enrolAuthenticator } from './mfa-support.js';
import {
  type SeededUser,
  auditEvents,
  seedAccount,
  seedHousehold,
  setDeactivated,
} from './support.js';

/** Deleting somebody's account as the administrator (S32, B26, ADR 0030). */
describe('POST /api/admin/users/:userId/deletion', () => {
  const t = new AdminTestApp();
  let person: SeededUser;
  let proof: { currentPassword: string };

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

  const remove = (body: Record<string, unknown> = proof) => t.post(person.id, 'deletion', body);
  const exists = async (table: 'app_user' | 'household', id: string) =>
    ((await t.dataSource.query(`SELECT 1 FROM ${table} WHERE id = $1`, [id])) as unknown[])
      .length === 1;
  const failures = async () =>
    (await auditEvents(t.app, 'admin.proof.failed')).map(({ actor_user_id, target_id, meta }) => [
      actor_user_id,
      target_id,
      meta['reason'],
      meta['action'],
    ]);

  it('deletes the account as the person could, with the administrator as actor', async () => {
    const other = await t.newUser('other');
    const shared = await seedHousehold(t.app, {
      members: [
        { userId: person.id, role: 'admin' },
        { userId: other.id, role: 'member' },
      ],
    });
    const account = await seedAccount(t.app, shared, { ownerId: person.id });
    await t.signIn(person);

    expect((await remove()).status).toBe(204);
    expect(await exists('app_user', person.id)).toBe(false);
    expect(await exists('household', person.householdId)).toBe(false);
    expect(await t.sessionsOf(person.id)).toEqual([]);
    expect(
      await t.dataSource.query(
        'SELECT user_id, role FROM household_member WHERE household_id = $1',
        [shared],
      ),
    ).toEqual([{ user_id: other.id, role: 'admin' }]);
    expect(
      await t.dataSource.query('SELECT owner_id FROM account WHERE id = $1', [account]),
    ).toEqual([{ owner_id: null }]);
    expect(await auditEvents(t.app, 'auth.account.deleted')).toEqual([
      {
        actor_user_id: t.admin.id,
        household_id: null,
        target_type: 'app_user',
        target_id: person.id,
        meta: { ip: expect.any(String), endedSessions: 1 },
      },
    ]);
    // Nobody is left to be told, and the session of the administrator goes on.
    await t.app.get(BackgroundTasks).drain();
    expect(await mailsTo(person.email)).toEqual([]);
    const again = await remove();
    expect(again.status).toBe(404);
    expect(again.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
  });

  it('works in a household of both, and for a deactivated account', async () => {
    const shared = await seedHousehold(t.app, {
      members: [
        { userId: person.id, role: 'admin' },
        { userId: t.admin.id, role: 'member' },
      ],
    });
    await setDeactivated(t.dataSource, person.id);
    expect((await remove()).status).toBe(204);
    expect(
      await t.dataSource.query(
        'SELECT user_id, role FROM household_member WHERE household_id = $1',
        [shared],
      ),
    ).toEqual([{ user_id: t.admin.id, role: 'admin' }]);
  });

  it('needs the password, and a code with a second factor', async () => {
    const wrong = await remove({ currentPassword: 'wrong' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.errors).toEqual({
      currentPassword: { code: CURRENT_PASSWORD_INCORRECT, params: {} },
    });
    expect((await remove({})).status).toBe(400);
    const authenticator = await enrolAuthenticator(t.app, t.clock, t.admin);
    expect((await remove()).body.errors).toMatchObject({ code: { code: 'IS_STRING' } });
    const code = authenticator.wrongCode();
    expect((await remove({ ...proof, code })).body.errors).toMatchObject({
      code: { code: MFA_CODE_INVALID },
    });
    expect(await exists('app_user', person.id)).toBe(true);
    expect(await failures()).toEqual(
      expect.arrayContaining([
        [null, person.id, 'wrong_password', 'deletion'],
        [null, person.id, 'wrong_code', 'deletion'],
      ]),
    );
    expect((await remove({ ...proof, code: authenticator.code() })).status).toBe(204);
    await t.dataSource.query('DELETE FROM user_recovery_code WHERE user_id = $1', [t.admin.id]);
    await t.dataSource.query('DELETE FROM user_totp WHERE user_id = $1', [t.admin.id]);
  });

  it('answers 404 if the account went while the password was checked', async () => {
    const response = await t.whileProving(
      async () => {
        await t.dataSource.query('DELETE FROM household WHERE id = $1', [person.householdId]);
        await t.dataSource.query('DELETE FROM app_user WHERE id = $1', [person.id]);
      },
      () => remove(),
    );
    expect(response.status).toBe(404);
    expect(await auditEvents(t.app, 'auth.account.deleted')).toEqual([]);
  });

  it('is refused if the role moved or the session ended while the password was checked', async () => {
    const move = (id: string) =>
      t.dataSource.query('UPDATE instance_settings SET admin_user_id = $1', [id]);
    // To the person: the administrator can never be deleted.
    const moved = await t.whileProving(
      () => move(person.id),
      () => remove(),
    );
    await move(t.admin.id);
    expect(moved.status).toBe(403);
    expect(moved.body).toMatchObject({ code: ErrorCode.FORBIDDEN });
    const ended = await t.whileProving(
      () => t.dataSource.query('DELETE FROM user_session WHERE user_id = $1', [t.admin.id]),
      () => remove(),
    );
    expect(ended.status).toBe(401);
    expect(await exists('app_user', person.id)).toBe(true);
  });
});
