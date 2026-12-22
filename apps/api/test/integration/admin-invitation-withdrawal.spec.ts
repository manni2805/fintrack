import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { describeAdminAccess } from './admin-access-tests.js';
import { AdminTestApp } from './admin-support.js';
import { type RowLock, lockWaitStarted, whileLocked } from './locks.js';
import { auditEvents, createAppInvitation, fetchCsrf, withSession } from './support.js';

const PATH = '/api/admin/invitations';

/** Withdrawing an invitation to this instance (B36, ADR 0010). */
describe('withdrawing an app invitation', () => {
  const t = new AdminTestApp();
  let invitation: { id: string; token: string };
  let count = 0;

  beforeAll(() => t.start());
  afterAll(() => t.app.close());

  beforeEach(async () => {
    await t.dataSource.query("UPDATE instance_settings SET registration_mode = 'invite'");
    await t.dataSource.query('DELETE FROM app_invitation');
    await t.dataSource.query('DELETE FROM audit_event');
    invitation = await createAppInvitation(t.app, null);
    count += 1;
  });

  const withdraw = (id = invitation.id) => t.call({ method: 'delete', path: `${PATH}/${id}` });
  const expectGone = async (id?: string) => {
    const response = await withdraw(id);
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
  };
  const register = async () => {
    const ip = t.ip();
    return request(t.server)
      .post('/api/auth/register')
      .set(withSession(await fetchCsrf(t.server, { ip }), ip))
      .send({
        name: 'Lena Beispiel',
        email: `invited-${count}@example.test`,
        password: 'ein langer Satz als Passwort',
        language: 'de',
        invitationToken: invitation.token,
      });
  };
  const row = async () =>
    (
      (await t.dataSource.query(
        `SELECT revoked_at, accepted_at IS NOT NULL AS used FROM app_invitation WHERE id = $1`,
        [invitation.id],
      )) as { revoked_at: Date | null; used: boolean }[]
    )[0];
  const revocations = () => auditEvents(t.app, 'invitation.app.revoked');

  it.each(['invite', 'closed'])('ends its link at once, in the mode %s', async (mode) => {
    await t.dataSource.query('UPDATE instance_settings SET registration_mode = $1', [mode]);
    // The id is written as the database does, whatever the letters of the request.
    const response = await withdraw(invitation.id.toUpperCase());
    expect(response.status).toBe(204);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(await row()).toEqual({ revoked_at: t.clock.now(), used: false });
    expect(await revocations()).toEqual([
      {
        actor_user_id: t.admin.id,
        household_id: null,
        target_type: 'app_invitation',
        target_id: invitation.id,
        meta: { ip: expect.any(String) },
      },
    ]);
    await t.dataSource.query("UPDATE instance_settings SET registration_mode = 'invite'");
    const signUp = await register();
    expect(signUp.status).toBe(404);
    expect(signUp.body).toMatchObject({ code: ErrorCode.INVITATION_INVALID });
    expect((await t.call({ method: 'get', path: PATH })).body).toEqual([]);
  });

  it('answers 404 the second time and keeps the first time', async () => {
    await withdraw();
    const first = await row();
    t.clock.advance(60_000);
    await expectGone();
    expect(await row()).toEqual(first);
    expect(await revocations()).toHaveLength(1);
  });

  it('answers 404 for a used and an expired one', async () => {
    expect((await register()).status).toBe(200);
    await expectGone();
    expect(await row()).toEqual({ revoked_at: null, used: true });
    const expired = await createAppInvitation(t.app);
    await t.dataSource.query('UPDATE app_invitation SET expires_at = $2 WHERE id = $1', [
      expired.id,
      new Date(t.clock.now().getTime() + 1),
    ]);
    t.clock.advance(1);
    await expectGone(expired.id);
    expect(await revocations()).toEqual([]);
  });

  it.each([randomUUID(), 'not-a-uuid'])('answers 404 for %s', async (id) => {
    await expectGone(id);
    expect(await row()).toEqual({ revoked_at: null, used: false });
  });

  describe('at the same moment as the sign-up', () => {
    const invitationLock = (): RowLock => [
      'SELECT 1 FROM app_invitation WHERE id = $1 FOR UPDATE',
      [invitation.id],
    ];
    /** Starts once another request waits, so it comes second. */
    const second = (send: () => PromiseLike<{ status: number }>) => async () => {
      await lockWaitStarted(t.dataSource, 1);
      return send();
    };
    const accounts = () =>
      t.dataSource.query('SELECT 1 FROM app_user WHERE email = $1', [
        `invited-${count}@example.test`,
      ]) as Promise<unknown[]>;

    it('loses if the sign-up comes first', async () => {
      const [signUp, withdrawal] = await whileLocked<{ status: number }>(
        t.dataSource,
        invitationLock(),
        [register, second(withdraw)],
      );
      expect([signUp?.status, withdrawal?.status]).toEqual([200, 404]);
      expect(await row()).toEqual({ revoked_at: null, used: true });
      expect(await accounts()).toHaveLength(1);
      expect(await revocations()).toEqual([]);
    });

    it('wins if it comes first, and no account is created', async () => {
      const [withdrawal, signUp] = await whileLocked<{ status: number }>(
        t.dataSource,
        invitationLock(),
        [() => withdraw(), second(register)],
      );
      expect([withdrawal?.status, signUp?.status]).toEqual([204, 404]);
      expect(await row()).toEqual({ revoked_at: t.clock.now(), used: false });
      expect(await accounts()).toEqual([]);
    });
  });

  describeAdminAccess(t, 'withdraw one', () => ({
    method: 'delete',
    path: `${PATH}/${invitation.id}`,
  }));
});
