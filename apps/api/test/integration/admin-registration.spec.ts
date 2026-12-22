import { ErrorCode } from '@fintrack/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SETTINGS_LOCK, describeAdminAccess } from './admin-access-tests.js';
import { AdminTestApp } from './admin-support.js';
import { whileLocked } from './locks.js';
import { auditEvents } from './support.js';

const PATH = '/api/admin/registration';

/** Who can create an account (S33, ADR 0010). */
describe('the sign-up settings', () => {
  const t = new AdminTestApp();
  const earlier = new Date('2026-12-01T08:00:00.000Z');

  beforeAll(() => t.start());
  afterAll(() => t.app.close());

  beforeEach(async () => {
    await t.dataSource.query(
      `UPDATE instance_settings SET registration_mode = 'invite', household_invite_signup = false,
              updated_at = $1, updated_by = NULL`,
      [earlier],
    );
    await t.dataSource.query('DELETE FROM audit_event');
  });

  const read = () => t.call({ method: 'get', path: PATH });
  const change = (body: Record<string, unknown>) => t.call({ method: 'patch', path: PATH, body });
  const stored = async () =>
    (
      (await t.dataSource.query(
        `SELECT registration_mode AS mode, household_invite_signup AS household, updated_at,
                updated_by FROM instance_settings`,
      )) as Record<string, unknown>[]
    )[0];
  const unchanged = { mode: 'invite', household: false, updated_at: earlier, updated_by: null };
  const recorded = () => auditEvents(t.app, 'admin.registration.updated');
  const event = (meta: Record<string, unknown>) => ({
    actor_user_id: t.admin.id,
    household_id: null,
    target_type: null,
    target_id: null,
    meta: { ip: expect.any(String), ...meta },
  });

  it('are the two values of the instance', async () => {
    const response = await read();
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual({ registrationMode: 'invite', householdInviteSignup: false });
  });

  it('change one at a time, and the log has the old and the new value', async () => {
    const mode = await change({ registrationMode: 'closed' });
    expect(mode.status).toBe(200);
    expect(mode.headers['cache-control']).toBe('no-store');
    expect(mode.body).toEqual({ registrationMode: 'closed', householdInviteSignup: false });
    expect(await stored()).toEqual({
      mode: 'closed',
      household: false,
      updated_at: t.clock.now(),
      updated_by: t.admin.id,
    });
    t.clock.advance(1000);
    const household = await change({ householdInviteSignup: true });
    expect(household.body).toEqual({ registrationMode: 'closed', householdInviteSignup: true });
    expect((await read()).body).toEqual(household.body);
    expect(await recorded()).toEqual([
      event({ registrationMode: { from: 'invite', to: 'closed' } }),
      event({ householdInviteSignup: { from: false, to: true } }),
    ]);
  });

  it('change together, and only what changed is in the log', async () => {
    await change({ registrationMode: 'open', householdInviteSignup: true });
    t.clock.advance(1000);
    await change({ registrationMode: 'open', householdInviteSignup: false });
    expect(await recorded()).toEqual([
      event({
        registrationMode: { from: 'invite', to: 'open' },
        householdInviteSignup: { from: false, to: true },
      }),
      event({ householdInviteSignup: { from: true, to: false } }),
    ]);
  });

  it('are neither written nor recorded if they are the same', async () => {
    const response = await change({ registrationMode: 'invite', householdInviteSignup: false });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ registrationMode: 'invite', householdInviteSignup: false });
    expect(await stored()).toEqual(unchanged);
    expect(await recorded()).toEqual([]);
  });

  it('work at once', async () => {
    for (const registrationMode of ['open', 'closed', 'invite']) {
      await change({ registrationMode });
      const config = await request(t.server).get('/api/config');
      expect(config.body).toMatchObject({ registrationMode });
    }
  });

  it.each<[string, object, Record<string, string> | undefined]>([
    ['nothing to change', {}, undefined],
    ['an unknown mode', { registrationMode: 'secret' }, { registrationMode: 'IS_IN' }],
    ['no mode', { registrationMode: null }, { registrationMode: 'IS_IN' }],
    [
      'a text for the switch',
      { householdInviteSignup: 'true' },
      { householdInviteSignup: 'IS_BOOLEAN' },
    ],
    ['another setting', { adminUserId: 'me' }, { adminUserId: 'UNKNOWN_FIELD' }],
  ])('refuse %s', async (_, body, errors) => {
    const response = await change(body as Record<string, unknown>);
    expect(response.status).toBe(400);
    const problem = response.body as { code: string; errors?: Record<string, { code: string }> };
    expect(problem.code).toBe(ErrorCode.VALIDATION_FAILED);
    expect(
      problem.errors &&
        Object.fromEntries(
          Object.entries(problem.errors).map(([field, { code }]) => [field, code]),
        ),
    ).toEqual(errors);
    expect(await stored()).toEqual(unchanged);
  });

  it('record what each of two changes at the same time really changed', async () => {
    const answers = await whileLocked(t.dataSource, SETTINGS_LOCK, [
      () => change({ registrationMode: 'closed' }),
      () => change({ registrationMode: 'closed' }),
    ]);
    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    expect(await recorded()).toEqual([
      event({ registrationMode: { from: 'invite', to: 'closed' } }),
    ]);
  });

  describeAdminAccess(t, 'read them', () => ({ method: 'get', path: PATH }));
  describeAdminAccess(t, 'change them', () => ({
    method: 'patch',
    path: PATH,
    body: { registrationMode: 'open' },
  }));
});
