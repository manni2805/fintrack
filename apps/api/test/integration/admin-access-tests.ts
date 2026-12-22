import { ErrorCode } from '@fintrack/shared';
import request, { type Response } from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AdminCall, AdminTestApp } from './admin-support.js';
import { type RowLock, whileLocked } from './locks.js';
import { SAME_ORIGIN, cookieHeader, makeAdministrator } from './support.js';

export const SETTINGS_LOCK: RowLock = [
  'SELECT 1 FROM instance_settings WHERE id = 1 FOR UPDATE',
  [],
];

const expectError = (response: Response, status: number, code: string) => {
  expect(response.status).toBe(status);
  expect(response.body).toMatchObject({ code });
  expect(response.headers['cache-control']).toBe('no-store');
};

/** What the administration of the sign-up can change, and what it recorded. */
const everything = async (t: AdminTestApp) =>
  JSON.stringify([
    await t.dataSource.query(
      `SELECT registration_mode, household_invite_signup, updated_at, updated_by
         FROM instance_settings`,
    ),
    await t.dataSource.query('SELECT * FROM app_invitation ORDER BY id'),
    await t.dataSource.query('SELECT action, target_id FROM audit_event ORDER BY id'),
  ]);

/**
 * The tests of who may use a route of the administration that is about no user (ADR 0030). `call` is
 * a request that would succeed, made anew for each test.
 */
export function describeAdminAccess(
  t: AdminTestApp,
  name: string,
  call: () => AdminCall | Promise<AdminCall>,
): void {
  describe(`who may ${name}`, () => {
    let valid: AdminCall;
    let before: string;

    beforeEach(async () => {
      await makeAdministrator(t.dataSource, t.admin.id);
      valid = await call();
      before = await everything(t);
    });

    it('nobody without a session', async () => {
      const { method, path, body } = valid;
      const response = await request(t.server)[method](path).set(SAME_ORIGIN).send(body);
      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
      expect(await everything(t)).toBe(before);
    });

    it('nobody else, not even the previous administrator', async () => {
      const other = await t.signIn(await t.newUser('other'));
      await t.dataSource.query("DELETE FROM audit_event WHERE action LIKE 'auth.%'");
      before = await everything(t);
      expectError(await t.call(valid, other), 403, ErrorCode.FORBIDDEN);
      await makeAdministrator(t.dataSource, (await t.newUser('next')).id);
      expectError(await t.call(valid), 403, ErrorCode.FORBIDDEN);
      expect(await everything(t)).toBe(before);
    });

    it('no page of another site, and nobody who lost the role while the request waited', async () => {
      const { method, path, body } = valid;
      // Reading changes nothing, so it needs neither.
      if (method === 'get') return;
      const agent = request(t.server);
      const forged = await agent[method](path)
        .set({ ...SAME_ORIGIN, Cookie: cookieHeader(t.session.token) })
        .send(body);
      expect(forged.status).toBe(403);
      expect(forged.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });

      const next = await t.newUser('next');
      const answers = await whileLocked(
        t.dataSource,
        SETTINGS_LOCK,
        [() => t.call(valid)],
        (runner) => runner.query('UPDATE instance_settings SET admin_user_id = $1', [next.id]),
      );
      for (const late of answers) expectError(late, 403, ErrorCode.FORBIDDEN);
      expect(await everything(t)).toBe(before);
    });
  });
}
