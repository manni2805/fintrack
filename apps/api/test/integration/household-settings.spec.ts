import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type BrowserSession,
  SAME_ORIGIN,
  type SeededUser,
  auditEvents,
  cookieHeader,
  createTestApp,
  createTestDatabase,
  seedHousehold,
  seedUser,
  signIn,
  testConfig,
  withSession,
} from './support.js';

describe('rename, sharing switches and dissolve (B19, S13)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let admin: SeededUser;
  let editor: SeededUser;
  let stranger: SeededUser;
  let adminSession: BrowserSession;
  let editorSession: BrowserSession;
  let strangerSession: BrowserSession;
  let shared: string;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()));
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    admin = await seedUser(app, { email: 'admin@example.org' });
    editor = await seedUser(app, { email: 'editor@example.org' });
    stranger = await seedUser(app, { email: 'stranger@example.org' });
    adminSession = await signIn(server, admin);
    editorSession = await signIn(server, editor);
    strangerSession = await signIn(server, stranger);
  });

  beforeEach(async () => {
    shared = await seedHousehold(app, {
      name: `Haushalt ${Math.random().toString(36).slice(2, 8)}`,
      members: [
        { userId: admin.id, role: 'admin', canEdit: true },
        { userId: editor.id, role: 'member', canEdit: true },
      ],
    });
  });

  afterAll(async () => {
    await app.close();
  });

  const patch = (hid: string, session: BrowserSession, body: unknown) =>
    request(server)
      .patch(`/api/households/${hid}`)
      .set(withSession(session))
      .send(body as object);

  const dissolve = (hid: string, session: BrowserSession) =>
    request(server).delete(`/api/households/${hid}`).set(withSession(session));

  const row = async (hid: string) =>
    (
      (await dataSource.query(
        `SELECT name, share_goals, share_rates, share_balances, share_exemption
           FROM household WHERE id = $1`,
        [hid],
      )) as Record<string, unknown>[]
    )[0];

  describe('PATCH /api/households/:hid', () => {
    it('renames the household and switches sharing for an admin', async () => {
      const response = await patch(shared, adminSession, {
        name: ' Wir drei ',
        shareRates: false,
        shareExemption: false,
      });
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        id: shared,
        name: 'Wir drei',
        shareGoals: true,
        shareRates: false,
        shareBalances: true,
        shareExemption: false,
      });
      expect(await row(shared)).toEqual({
        name: 'Wir drei',
        share_goals: true,
        share_rates: false,
        share_balances: true,
        share_exemption: false,
      });
      const [event] = (await auditEvents(app, 'household.updated')).filter(
        (e) => e.household_id === shared,
      );
      expect(event).toEqual({
        actor_user_id: admin.id,
        household_id: shared,
        target_type: 'household',
        target_id: shared,
        meta: { renamed: true, shareRates: false, shareExemption: false },
      });
    });

    it('changes only the fields sent', async () => {
      const before = await row(shared);
      const response = await patch(shared, adminSession, { shareGoals: false });
      expect(response.status).toBe(200);
      expect(await row(shared)).toEqual({ ...before, share_goals: false });
    });

    it('refuses a name the admin already uses for another household', async () => {
      const before = await row(shared);
      await seedHousehold(app, {
        name: 'Ferienhaus',
        members: [{ userId: admin.id, role: 'admin' }],
      });
      const response = await patch(shared, adminSession, { name: 'ferienhaus' });
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ errors: { name: { code: 'HOUSEHOLD_NAME_TAKEN' } } });
      expect(await row(shared)).toEqual(before);
      // Its own name again is fine.
      expect((await patch(shared, adminSession, { name: before!['name'] })).status).toBe(200);
    });

    it('answers 403 FORBIDDEN to a member who is not an admin and changes nothing', async () => {
      const before = await row(shared);
      const response = await patch(shared, editorSession, { name: 'Gekapert', shareGoals: false });
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ErrorCode.FORBIDDEN });
      expect(await row(shared)).toEqual(before);
    });

    it('answers 404 to someone from another household and changes nothing', async () => {
      const before = await row(shared);
      const response = await patch(shared, strangerSession, { name: 'Gekapert' });
      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
      expect(await row(shared)).toEqual(before);
      // Their own private household id in the path does not help either.
      expect((await patch(stranger.householdId, adminSession, { name: 'X' })).status).toBe(404);
    });

    it('renames the private household but never turns its sharing off', async () => {
      const renamed = await patch(admin.householdId, adminSession, { name: 'Meins' });
      expect(renamed.status).toBe(200);
      expect(renamed.body).toMatchObject({ name: 'Meins', isPrivate: true });
      const before = await row(admin.householdId);
      const sharing = await patch(admin.householdId, adminSession, { shareGoals: false });
      expect(sharing.status).toBe(403);
      expect(sharing.body).toMatchObject({ code: ErrorCode.FORBIDDEN });
      expect(await row(admin.householdId)).toEqual(before);
    });

    it.each([
      ['an empty name', { name: '  ' }, 'name'],
      ['a name over 30 characters', { name: 'x'.repeat(31) }, 'name'],
      [
        'a name of 31 code points that validator.js counts as 30',
        { name: `${'x'.repeat(29)}\u2764\uFE0F` },
        'name',
      ],
      ['a name with a NUL', { name: 'Wir\u0000drei' }, 'name'],
      ['a null name', { name: null }, 'name'],
      ['a switch that is not a boolean', { shareGoals: 'yes' }, 'shareGoals'],
      ['a null switch', { shareRates: null }, 'shareRates'],
      ['a server-owned field', { isPrivate: true }, 'isPrivate'],
    ])('answers 400 VALIDATION_FAILED for %s', async (_case, body, field) => {
      const before = await row(shared);
      const response = await patch(shared, adminSession, body);
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: ErrorCode.VALIDATION_FAILED });
      expect(Object.keys((response.body as { errors: object }).errors)).toContain(field);
      expect(await row(shared)).toEqual(before);
    });

    it('answers 401 without a session and 403 without a CSRF token', async () => {
      const anonymous = await request(server)
        .patch(`/api/households/${shared}`)
        .set(SAME_ORIGIN)
        .send({ name: 'X' });
      expect(anonymous.status).toBe(401);
      const noToken = await request(server)
        .patch(`/api/households/${shared}`)
        .set({ ...SAME_ORIGIN, Cookie: cookieHeader(adminSession.token) })
        .send({ name: 'X' });
      expect(noToken.status).toBe(403);
      expect(noToken.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
    });
  });

  describe('DELETE /api/households/:hid', () => {
    const exists = async (hid: string) =>
      (
        (await dataSource.query('SELECT count(*)::int AS count FROM household WHERE id = $1', [
          hid,
        ])) as { count: number }[]
      )[0]!.count === 1;

    it('dissolves the household with its memberships for an admin', async () => {
      await dataSource.query(
        'UPDATE user_preferences SET active_household_id = $1 WHERE user_id = $2',
        [shared, editor.id],
      );
      const response = await dissolve(shared, adminSession);
      expect(response.status).toBe(204);
      expect(await exists(shared)).toBe(false);
      expect(
        await dataSource.query(
          'SELECT count(*)::int AS count FROM household_member WHERE household_id = $1',
          [shared],
        ),
      ).toEqual([{ count: 0 }]);
      const me = await request(server)
        .get('/api/auth/me')
        .set('Cookie', cookieHeader(editorSession.token));
      expect(me.body).toMatchObject({ activeHouseholdId: editor.householdId });
      const [event] = (await auditEvents(app, 'household.dissolved')).filter(
        (e) => e.household_id === shared,
      );
      expect(event).toEqual({
        actor_user_id: admin.id,
        household_id: shared,
        target_type: 'household',
        target_id: shared,
        meta: { memberCount: 2 },
      });
    });

    it('answers 403 to a member who is not an admin', async () => {
      const response = await dissolve(shared, editorSession);
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ErrorCode.FORBIDDEN });
      expect(await exists(shared)).toBe(true);
    });

    it('answers 404 to someone from another household', async () => {
      const response = await dissolve(shared, strangerSession);
      expect(response.status).toBe(404);
      expect(await exists(shared)).toBe(true);
    });

    it('never dissolves the private household', async () => {
      const response = await dissolve(admin.householdId, adminSession);
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ErrorCode.FORBIDDEN });
      expect(await exists(admin.householdId)).toBe(true);
    });

    it('answers 401 without a session and 403 without a CSRF token', async () => {
      expect(
        (await request(server).delete(`/api/households/${shared}`).set(SAME_ORIGIN)).status,
      ).toBe(401);
      const noToken = await request(server)
        .delete(`/api/households/${shared}`)
        .set({ ...SAME_ORIGIN, Cookie: cookieHeader(adminSession.token) });
      expect(noToken.status).toBe(403);
      expect(noToken.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
      expect(await exists(shared)).toBe(true);
    });
  });
});
