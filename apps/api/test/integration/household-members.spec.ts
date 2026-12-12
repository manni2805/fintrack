import { randomUUID } from 'node:crypto';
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

describe('leave, change and remove members (S13, B22)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let admin: SeededUser;
  let editor: SeededUser;
  let viewer: SeededUser;
  let stranger: SeededUser;
  const session: Record<string, BrowserSession> = {};
  let shared: string;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()));
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    admin = await seedUser(app, { email: 'admin@example.org' });
    editor = await seedUser(app, { email: 'editor@example.org' });
    viewer = await seedUser(app, { email: 'viewer@example.org' });
    stranger = await seedUser(app, { email: 'stranger@example.org' });
    for (const user of [admin, editor, viewer, stranger]) {
      session[user.id] = await signIn(server, user);
    }
  });

  beforeEach(async () => {
    shared = await seedHousehold(app, {
      members: [
        { userId: admin.id, role: 'admin', canEdit: true },
        { userId: editor.id, role: 'member', canEdit: true },
        { userId: viewer.id, role: 'member', canEdit: false },
      ],
    });
  });

  afterAll(async () => {
    await app.close();
  });

  const as = (user: SeededUser) => withSession(session[user.id]!);

  const memberships = async (hid: string) =>
    (await dataSource.query(
      `SELECT user_id, role, can_edit FROM household_member WHERE household_id = $1
        ORDER BY joined_at`,
      [hid],
    )) as { user_id: string; role: string; can_edit: boolean }[];

  const householdExists = async (hid: string) =>
    (
      (await dataSource.query('SELECT count(*)::int AS count FROM household WHERE id = $1', [
        hid,
      ])) as { count: number }[]
    )[0]!.count === 1;

  const leave = (hid: string, user: SeededUser) =>
    request(server).post(`/api/households/${hid}/leave`).set(as(user));

  const update = (hid: string, userId: string, user: SeededUser, body: unknown) =>
    request(server)
      .patch(`/api/households/${hid}/members/${userId}`)
      .set(as(user))
      .send(body as object);

  const remove = (hid: string, userId: string, user: SeededUser) =>
    request(server).delete(`/api/households/${hid}/members/${userId}`).set(as(user));

  describe('POST /api/households/:hid/leave', () => {
    it('lets a member leave', async () => {
      await dataSource.query(
        'UPDATE user_preferences SET active_household_id = $1 WHERE user_id = $2',
        [shared, viewer.id],
      );
      const response = await leave(shared, viewer);
      expect(response.status).toBe(204);
      expect((await memberships(shared)).map((m) => m.user_id)).toEqual([admin.id, editor.id]);
      const [preferences] = (await dataSource.query(
        'SELECT active_household_id FROM user_preferences WHERE user_id = $1',
        [viewer.id],
      )) as { active_household_id: string | null }[];
      expect(preferences!.active_household_id).toBeNull();
      const events = (await auditEvents(app, 'household.member.left')).filter(
        (e) => e.household_id === shared,
      );
      expect(events).toEqual([
        {
          actor_user_id: viewer.id,
          household_id: shared,
          target_type: 'app_user',
          target_id: viewer.id,
          meta: { householdDeleted: false },
        },
      ]);
    });

    it('answers 409 LAST_ADMIN to the last admin while others remain, and changes nothing', async () => {
      const before = await memberships(shared);
      const response = await leave(shared, admin);
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: ErrorCode.LAST_ADMIN });
      expect(await memberships(shared)).toEqual(before);
    });

    it('lets an admin leave when another admin remains', async () => {
      await dataSource.query(
        `UPDATE household_member SET role = 'admin' WHERE household_id = $1 AND user_id = $2`,
        [shared, editor.id],
      );
      expect((await leave(shared, admin)).status).toBe(204);
      expect((await memberships(shared)).map((m) => m.user_id)).toEqual([editor.id, viewer.id]);
    });

    it('deletes the household when the last member leaves', async () => {
      const alone = await seedHousehold(app, { members: [{ userId: admin.id, role: 'admin' }] });
      const response = await leave(alone, admin);
      expect(response.status).toBe(204);
      expect(await householdExists(alone)).toBe(false);
      const events = (await auditEvents(app, 'household.member.left')).filter(
        (e) => e.household_id === alone,
      );
      expect(events[0]?.meta).toEqual({ householdDeleted: true });
    });

    it('never leaves the private household', async () => {
      const response = await leave(admin.householdId, admin);
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ErrorCode.FORBIDDEN });
      expect(await memberships(admin.householdId)).toHaveLength(1);
    });

    it('answers 404 to someone from another household', async () => {
      const before = await memberships(shared);
      const response = await leave(shared, stranger);
      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
      expect(await memberships(shared)).toEqual(before);
    });

    it('answers 401 without a session and 403 without a CSRF token', async () => {
      const before = await memberships(shared);
      expect(
        (await request(server).post(`/api/households/${shared}/leave`).set(SAME_ORIGIN)).status,
      ).toBe(401);
      const noToken = await request(server)
        .post(`/api/households/${shared}/leave`)
        .set({ ...SAME_ORIGIN, Cookie: cookieHeader(session[viewer.id]!.token) });
      expect(noToken.status).toBe(403);
      expect(noToken.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
      expect(await memberships(shared)).toEqual(before);
    });
  });

  describe('PATCH /api/households/:hid/members/:userId', () => {
    it('lets an admin change role and permission', async () => {
      const response = await update(shared, viewer.id, admin, { role: 'admin', canEdit: true });
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        userId: viewer.id,
        name: 'Max Mustermann',
        email: 'viewer@example.org',
        role: 'admin',
        canEdit: true,
        joinedAt: '2026-12-01T08:02:00.000Z',
      });
      expect((await memberships(shared))[2]).toEqual({
        user_id: viewer.id,
        role: 'admin',
        can_edit: true,
      });
      const events = (await auditEvents(app, 'household.member.updated')).filter(
        (e) => e.household_id === shared,
      );
      expect(events).toEqual([
        {
          actor_user_id: admin.id,
          household_id: shared,
          target_type: 'app_user',
          target_id: viewer.id,
          meta: { role: 'admin', canEdit: true },
        },
      ]);
    });

    it('changes only the fields sent', async () => {
      expect((await update(shared, editor.id, admin, { canEdit: false })).status).toBe(200);
      expect((await memberships(shared))[1]).toEqual({
        user_id: editor.id,
        role: 'member',
        can_edit: false,
      });
    });

    it('changes nothing and records nothing for an empty body', async () => {
      const before = await memberships(shared);
      const response = await update(shared, editor.id, admin, {});
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ userId: editor.id, role: 'member', canEdit: true });
      expect(await memberships(shared)).toEqual(before);
      const events = (await auditEvents(app, 'household.member.updated')).filter(
        (event) => event.household_id === shared,
      );
      expect(events).toEqual([]);
    });

    it('never demotes the last admin, not even by themselves', async () => {
      const before = await memberships(shared);
      const response = await update(shared, admin.id, admin, { role: 'member' });
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: ErrorCode.LAST_ADMIN });
      expect(await memberships(shared)).toEqual(before);
      // With a second admin, stepping down works (hand over, then step down; S13).
      expect((await update(shared, editor.id, admin, { role: 'admin' })).status).toBe(200);
      expect((await update(shared, admin.id, admin, { role: 'member' })).status).toBe(200);
    });

    it('answers 403 to a member who is not an admin', async () => {
      const before = await memberships(shared);
      const response = await update(shared, editor.id, editor, { role: 'admin' });
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ErrorCode.FORBIDDEN });
      expect(await memberships(shared)).toEqual(before);
    });

    it('answers 404 for a user who is not a member and for another household', async () => {
      const notMember = await update(shared, stranger.id, admin, { canEdit: true });
      expect(notMember.status).toBe(404);
      expect((await update(shared, randomUUID(), admin, { canEdit: true })).status).toBe(404);
      const before = await memberships(shared);
      const foreign = await update(shared, viewer.id, stranger, { role: 'admin' });
      expect(foreign.status).toBe(404);
      expect(foreign.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
      expect(await memberships(shared)).toEqual(before);
      // A member of the household cannot be reached through another household's path.
      const other = await seedHousehold(app, { members: [{ userId: admin.id, role: 'admin' }] });
      expect((await update(other, viewer.id, admin, { canEdit: true })).status).toBe(404);
      expect(await memberships(shared)).toEqual(before);
    });

    it('answers 403 in the private household', async () => {
      const response = await update(admin.householdId, admin.id, admin, { canEdit: false });
      expect(response.status).toBe(403);
    });

    it.each([
      ['an unknown role', { role: 'owner' }, 'role'],
      ['a permission that is not a boolean', { canEdit: 'yes' }, 'canEdit'],
      ['a null role', { role: null }, 'role'],
      ['a server-owned field', { joinedAt: '2026-01-01T00:00:00Z' }, 'joinedAt'],
    ])('answers 400 VALIDATION_FAILED for %s', async (_case, body, field) => {
      const before = await memberships(shared);
      const response = await update(shared, viewer.id, admin, body);
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: ErrorCode.VALIDATION_FAILED });
      expect(Object.keys((response.body as { errors: object }).errors)).toContain(field);
      expect(await memberships(shared)).toEqual(before);
    });

    it('answers 400 for a user id that is not a UUID', async () => {
      const response = await update(shared, 'abc', admin, { canEdit: true });
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: ErrorCode.VALIDATION_FAILED });
    });

    it('answers 401 without a session and 403 without a CSRF token', async () => {
      const path = `/api/households/${shared}/members/${viewer.id}`;
      expect((await request(server).patch(path).set(SAME_ORIGIN).send({})).status).toBe(401);
      const noToken = await request(server)
        .patch(path)
        .set({ ...SAME_ORIGIN, Cookie: cookieHeader(session[admin.id]!.token) })
        .send({ canEdit: true });
      expect(noToken.status).toBe(403);
      expect(noToken.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
    });
  });

  describe('DELETE /api/households/:hid/members/:userId', () => {
    it('lets an admin remove a member', async () => {
      const response = await remove(shared, editor.id, admin);
      expect(response.status).toBe(204);
      expect((await memberships(shared)).map((m) => m.user_id)).toEqual([admin.id, viewer.id]);
      const events = (await auditEvents(app, 'household.member.removed')).filter(
        (e) => e.household_id === shared,
      );
      expect(events).toEqual([
        {
          actor_user_id: admin.id,
          household_id: shared,
          target_type: 'app_user',
          target_id: editor.id,
          meta: {},
        },
      ]);
    });

    it('lets an admin remove another admin', async () => {
      await update(shared, editor.id, admin, { role: 'admin' });
      expect((await remove(shared, editor.id, admin)).status).toBe(204);
    });

    it('treats removing oneself as leaving: the last admin is refused', async () => {
      const before = await memberships(shared);
      const response = await remove(shared, admin.id, admin);
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: ErrorCode.LAST_ADMIN });
      expect(await memberships(shared)).toEqual(before);
    });

    it('answers 403 to a member who is not an admin and 404 to another household', async () => {
      const before = await memberships(shared);
      expect((await remove(shared, viewer.id, editor)).status).toBe(403);
      const foreign = await remove(shared, viewer.id, stranger);
      expect(foreign.status).toBe(404);
      expect(foreign.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
      expect((await remove(shared, stranger.id, admin)).status).toBe(404);
      expect(await memberships(shared)).toEqual(before);
    });

    it('answers 403 in the private household', async () => {
      expect((await remove(admin.householdId, admin.id, admin)).status).toBe(403);
      expect(await memberships(admin.householdId)).toHaveLength(1);
    });

    it('answers 401 without a session and 403 without a CSRF token', async () => {
      const path = `/api/households/${shared}/members/${viewer.id}`;
      expect((await request(server).delete(path).set(SAME_ORIGIN)).status).toBe(401);
      const noToken = await request(server)
        .delete(path)
        .set({ ...SAME_ORIGIN, Cookie: cookieHeader(session[admin.id]!.token) });
      expect(noToken.status).toBe(403);
      expect(await memberships(shared)).toHaveLength(3);
    });
  });
});
