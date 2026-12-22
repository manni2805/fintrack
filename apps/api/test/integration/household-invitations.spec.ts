import { createHash, randomUUID } from 'node:crypto';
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
  TestClock,
  auditEvents,
  captureLogs,
  cookieHeader,
  createTestApp,
  createTestDatabase,
  seedHousehold,
  seedUser,
  signIn,
  testConfig,
  withSession,
} from './support.js';

const DAY = 24 * 60 * 60 * 1000;
const sha256 = (value: string) => createHash('sha256').update(value).digest();
const LINK = /^https:\/\/fintrack\.test\/invitation#token=([A-Za-z0-9_-]{43})$/;

interface InvitationBody {
  id: string;
  via: string;
  email: string | null;
  status: string;
  canEdit: boolean;
  createdAt: string;
  expiresAt: string;
  invitedByName: string | null;
  link?: string;
}

describe('household link invitations (B20, B21)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  const clock = new TestClock(new Date('2026-12-10T08:00:00.000Z'));
  let admin: SeededUser;
  let editor: SeededUser;
  let stranger: SeededUser;
  const session: Record<string, BrowserSession> = {};
  let shared: string;
  let strangerShared: string;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    admin = await seedUser(app, { email: 'admin@example.org', name: 'Anna Admin' });
    editor = await seedUser(app, { email: 'editor@example.org' });
    stranger = await seedUser(app, { email: 'stranger@example.org' });
    for (const user of [admin, editor, stranger]) session[user.id] = await signIn(server, user);
    strangerShared = await seedHousehold(app, {
      members: [{ userId: stranger.id, role: 'admin' }],
    });
  });

  beforeEach(async () => {
    shared = await seedHousehold(app, {
      members: [
        { userId: admin.id, role: 'admin', canEdit: true },
        { userId: editor.id, role: 'member', canEdit: true },
      ],
    });
    // Every test starts with fresh rate-limit windows.
    await dataSource.query('DELETE FROM rate_limit_counter');
  });

  afterAll(async () => {
    await app.close();
  });

  const as = (user: SeededUser) => withSession(session[user.id]!);
  const base = (hid: string) => `/api/households/${hid}/invitations`;

  const create = (hid: string, user: SeededUser, body: unknown = { canEdit: false }) =>
    request(server)
      .post(base(hid))
      .set(as(user))
      .send(body as object);

  const invitationRows = async (hid: string) =>
    (await dataSource.query(
      `SELECT id, via, email, token_hash, can_edit, created_by, expires_at, revoked_at
         FROM household_invitation WHERE household_id = $1 ORDER BY created_at, id`,
      [hid],
    )) as {
      id: string;
      token_hash: Buffer;
      expires_at: Date;
      revoked_at: Date | null;
      [key: string]: unknown;
    }[];

  describe('POST /api/households/:hid/invitations', () => {
    it('creates a link invitation and returns the link once', async () => {
      const response = await create(shared, admin, { canEdit: true });
      expect(response.status).toBe(201);
      expect(response.headers['cache-control']).toBe('no-store');
      const body = response.body as InvitationBody;
      expect(body).toEqual({
        id: expect.any(String) as string,
        via: 'link',
        email: null,
        status: 'pending',
        canEdit: true,
        createdAt: '2026-12-10T08:00:00.000Z',
        expiresAt: '2026-12-17T08:00:00.000Z',
        invitedByName: 'Anna Admin',
        link: expect.stringMatching(LINK) as string,
      });
      const token = LINK.exec(body.link!)![1]!;
      const [row] = await invitationRows(shared);
      expect(row).toMatchObject({
        id: body.id,
        via: 'link',
        email: null,
        can_edit: true,
        created_by: admin.id,
      });
      // Only the hash is stored.
      expect(row!.token_hash.equals(sha256(token))).toBe(true);
      const events = (await auditEvents(app, 'invitation.household.created')).filter(
        (e) => e.household_id === shared,
      );
      expect(events).toEqual([
        {
          actor_user_id: admin.id,
          household_id: shared,
          target_type: 'household_invitation',
          target_id: body.id,
          meta: { via: 'link', canEdit: true },
        },
      ]);
    });

    it('never writes the token or the link to the log', async () => {
      let link = '';
      const logs = await captureLogs(async () => {
        link = ((await create(shared, admin)).body as InvitationBody).link!;
      });
      expect(logs).not.toContain(LINK.exec(link)![1]!);
    });

    it('refuses an invitation by e-mail without SMTP (MAIL_DISABLED)', async () => {
      const response = await create(shared, admin, { canEdit: false, email: 'lena@example.org' });
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: { email: { code: 'MAIL_DISABLED' } },
      });
      expect(await invitationRows(shared)).toEqual([]);
    });

    it.each([
      ['no permission', {}, 'canEdit'],
      ['a permission that is not a boolean', { canEdit: 'yes' }, 'canEdit'],
      ['an e-mail that is not an address', { canEdit: true, email: 'lena' }, 'email'],
      ['a server-owned field', { canEdit: true, householdId: randomUUID() }, 'householdId'],
    ])('answers 400 VALIDATION_FAILED for %s', async (_case, body, field) => {
      const response = await create(shared, admin, body);
      expect(response.status).toBe(400);
      expect(Object.keys((response.body as { errors: object }).errors)).toContain(field);
      expect(await invitationRows(shared)).toEqual([]);
    });

    it('answers 403 to a member who is not an admin', async () => {
      const response = await create(shared, editor);
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ErrorCode.FORBIDDEN });
      expect(await invitationRows(shared)).toEqual([]);
    });

    it('never invites into a private household', async () => {
      const response = await create(admin.householdId, admin);
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ErrorCode.FORBIDDEN });
      expect(await invitationRows(admin.householdId)).toEqual([]);
    });

    it('answers 404 to someone from another household', async () => {
      const response = await create(shared, stranger);
      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
      expect(await invitationRows(shared)).toEqual([]);
    });

    it('answers 401 without a session and 403 without a CSRF token', async () => {
      expect(
        (await request(server).post(base(shared)).set(SAME_ORIGIN).send({ canEdit: true })).status,
      ).toBe(401);
      const noToken = await request(server)
        .post(base(shared))
        .set({ ...SAME_ORIGIN, Cookie: cookieHeader(session[admin.id]!.token) })
        .send({ canEdit: true });
      expect(noToken.status).toBe(403);
      expect(noToken.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
      expect(await invitationRows(shared)).toEqual([]);
    });

    it('limits creating and renewing to 20 per 15 minutes per account', async () => {
      for (let i = 0; i < 19; i++) expect((await create(shared, admin)).status).toBe(201);
      const [first] = await invitationRows(shared);
      expect(
        (
          await request(server)
            .post(`${base(shared)}/${first!.id}/renew`)
            .set(as(admin))
        ).status,
      ).toBe(200);
      const limited = await create(shared, admin);
      expect(limited.status).toBe(429);
      expect(limited.body).toMatchObject({ code: ErrorCode.RATE_LIMITED });
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
      expect(
        (
          await request(server)
            .post(`${base(shared)}/${first!.id}/renew`)
            .set(as(admin))
        ).status,
      ).toBe(429);
      expect(await invitationRows(shared)).toHaveLength(19);
      // Another admin is not affected.
      expect((await create(strangerShared, stranger)).status).toBe(201);
    });
  });

  describe('GET /api/households/:hid/invitations', () => {
    it('lists the invitations newest first with their derived status, without tokens', async () => {
      const ids: string[] = [];
      for (let i = 0; i < 4; i++) {
        ids.push(((await create(shared, admin)).body as InvitationBody).id);
        clock.advance(60_000);
      }
      const [accepted, revoked, expired, pending] = ids;
      await dataSource.query(
        'UPDATE household_invitation SET accepted_at = $2, accepted_by = $3 WHERE id = $1',
        [accepted, clock.now(), stranger.id],
      );
      await dataSource.query('UPDATE household_invitation SET revoked_at = $2 WHERE id = $1', [
        revoked,
        clock.now(),
      ]);
      await dataSource.query('UPDATE household_invitation SET expires_at = $2 WHERE id = $1', [
        expired,
        new Date(clock.now().getTime() - 1000),
      ]);
      const response = await request(server)
        .get(`${base(shared)}?page=1&pageSize=10`)
        .set('Cookie', cookieHeader(session[admin.id]!.token));
      expect(response.status).toBe(200);
      const body = response.body as { items: InvitationBody[]; total: number };
      expect(body).toMatchObject({ total: 4, page: 1, pageSize: 10 });
      expect(body.items.map((item) => [item.id, item.status])).toEqual([
        [pending, 'pending'],
        [expired, 'expired'],
        [revoked, 'revoked'],
        [accepted, 'accepted'],
      ]);
      expect(body.items[0]).not.toHaveProperty('link');
      expect(JSON.stringify(body)).not.toMatch(/token/i);

      const second = await request(server)
        .get(`${base(shared)}?page=2&pageSize=3`)
        .set('Cookie', cookieHeader(session[admin.id]!.token));
      expect((second.body as { items: InvitationBody[] }).items.map((i) => i.id)).toEqual([
        accepted,
      ]);
    });

    it('answers an empty list for the last page allowed', async () => {
      await create(shared, admin);
      const response = await request(server)
        .get(`${base(shared)}?page=1000000&pageSize=100`)
        .set('Cookie', cookieHeader(session[admin.id]!.token));
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        items: [],
        total: 1,
        page: 1_000_000,
        pageSize: 100,
        signupAllowed: false,
      });
    });

    it.each([
      ['open', false, true],
      ['open', true, true],
      ['invite', false, false],
      ['invite', true, true],
      ['closed', false, false],
      ['closed', true, true],
    ])(
      'in %s mode with household_invite_signup %s: signupAllowed %s, as the preview says',
      async (mode, flag, allowed) => {
        const setSettings = (registrationMode: string, inviteSignup: boolean) =>
          dataSource.query(
            'UPDATE instance_settings SET registration_mode = $1, household_invite_signup = $2',
            [registrationMode, inviteSignup],
          );
        await setSettings(mode, flag);
        try {
          const { link } = (await create(shared, admin)).body as InvitationBody;
          const list = await request(server)
            .get(base(shared))
            .set('Cookie', cookieHeader(session[admin.id]!.token));
          expect(list.status).toBe(200);
          expect(list.body).toMatchObject({ signupAllowed: allowed });
          const preview = await request(server)
            .post('/api/invitations/preview')
            .set(as(admin))
            .send({ token: LINK.exec(link!)![1] });
          expect(preview.body).toMatchObject({ kind: 'household', signupAllowed: allowed });
        } finally {
          await setSettings('invite', false);
        }
      },
    );

    it.each([
      ['page 0', '?page=0', { page: { code: 'MIN' } }],
      ['a page over the limit', '?page=1000001', { page: { code: 'MAX' } }],
      [
        'a page whose offset the database cannot hold',
        '?page=1000000000000000000',
        { page: { code: 'MAX' } },
      ],
      ['a page size over 100', '?pageSize=101', { pageSize: { code: 'MAX' } }],
      ['an unknown parameter', '?status=pending', { status: { code: 'UNKNOWN_FIELD' } }],
    ])('answers 400 for %s', async (_case, query, errors) => {
      const response = await request(server)
        .get(`${base(shared)}${query}`)
        .set('Cookie', cookieHeader(session[admin.id]!.token));
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: ErrorCode.VALIDATION_FAILED, errors });
    });

    it('answers 403 to members who are not admins, 404 to other households, 401 signed out', async () => {
      const get = (user?: SeededUser) => {
        const call = request(server).get(base(shared));
        return user === undefined
          ? call
          : call.set('Cookie', cookieHeader(session[user.id]!.token));
      };
      expect((await get(editor)).status).toBe(403);
      expect((await get(stranger)).status).toBe(404);
      expect((await get()).status).toBe(401);
    });
  });

  describe('POST …/invitations/:id/renew and DELETE …/invitations/:id', () => {
    const renew = (hid: string, id: string, user: SeededUser) =>
      request(server)
        .post(`${base(hid)}/${id}/renew`)
        .set(as(user));
    const revoke = (hid: string, id: string, user: SeededUser) =>
      request(server)
        .delete(`${base(hid)}/${id}`)
        .set(as(user));

    it('renews: a new token and 7 more days, the old link stops working', async () => {
      const created = (await create(shared, admin)).body as InvitationBody;
      const [before] = await invitationRows(shared);
      clock.advance(3 * DAY);
      const response = await renew(shared, created.id, admin);
      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      const body = response.body as InvitationBody;
      expect(body).toMatchObject({
        id: created.id,
        status: 'pending',
        createdAt: created.createdAt,
        expiresAt: new Date(clock.now().getTime() + 7 * DAY).toISOString(),
      });
      expect(body.link).not.toBe(created.link);
      const newToken = LINK.exec(body.link!)![1]!;
      const [after] = await invitationRows(shared);
      expect(after!.token_hash.equals(sha256(newToken))).toBe(true);
      expect(after!.token_hash.equals(before!.token_hash)).toBe(false);
      const events = (await auditEvents(app, 'invitation.household.renewed')).filter(
        (e) => e.household_id === shared,
      );
      expect(events).toEqual([
        {
          actor_user_id: admin.id,
          household_id: shared,
          target_type: 'household_invitation',
          target_id: created.id,
          meta: {},
        },
      ]);
    });

    it('takes over an invitation of another admin, whose link it replaces', async () => {
      const second = await seedUser(app, { email: 'second@example.org', name: 'Zoe Zweite' });
      session[second.id] = await signIn(server, second);
      await dataSource.query(
        `INSERT INTO household_member (household_id, user_id, role, can_edit, joined_at)
         VALUES ($1, $2, 'admin', false, now())`,
        [shared, second.id],
      );
      const created = (await create(shared, admin)).body as InvitationBody;
      const response = await renew(shared, created.id, second);
      expect(response.body).toMatchObject({ id: created.id, invitedByName: 'Zoe Zweite' });
      expect(await invitationRows(shared)).toEqual([
        expect.objectContaining({ id: created.id, created_by: second.id }),
      ]);
    });

    it('renews an expired invitation', async () => {
      const created = (await create(shared, admin)).body as InvitationBody;
      clock.advance(8 * DAY);
      const response = await renew(shared, created.id, admin);
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ status: 'pending' });
    });

    it('revokes an invitation at once', async () => {
      const created = (await create(shared, admin)).body as InvitationBody;
      const response = await revoke(shared, created.id, admin);
      expect(response.status).toBe(204);
      const [row] = await invitationRows(shared);
      expect(row!.revoked_at).toEqual(clock.now());
      const events = (await auditEvents(app, 'invitation.household.revoked')).filter(
        (e) => e.household_id === shared,
      );
      expect(events).toHaveLength(1);
      // Revoking again changes nothing; renewing a revoked invitation is refused.
      expect((await revoke(shared, created.id, admin)).status).toBe(204);
      expect((await invitationRows(shared))[0]!.revoked_at).toEqual(clock.now());
      const renewed = await renew(shared, created.id, admin);
      expect(renewed.status).toBe(409);
      expect(renewed.body).toMatchObject({ code: ErrorCode.INVITATION_INVALID });
    });

    it('refuses to renew or revoke an accepted invitation', async () => {
      const created = (await create(shared, admin)).body as InvitationBody;
      await dataSource.query(
        'UPDATE household_invitation SET accepted_at = $2, accepted_by = $3 WHERE id = $1',
        [created.id, clock.now(), stranger.id],
      );
      const before = await invitationRows(shared);
      expect((await renew(shared, created.id, admin)).status).toBe(409);
      expect((await revoke(shared, created.id, admin)).status).toBe(409);
      expect(await invitationRows(shared)).toEqual(before);
    });

    it('answers 404 for an invitation of another household, also under the own path', async () => {
      const foreign = (await create(strangerShared, stranger)).body as InvitationBody;
      const before = await invitationRows(strangerShared);
      expect((await renew(shared, foreign.id, admin)).status).toBe(404);
      expect((await revoke(shared, foreign.id, admin)).status).toBe(404);
      expect((await renew(strangerShared, foreign.id, admin)).status).toBe(404);
      expect((await revoke(strangerShared, foreign.id, admin)).status).toBe(404);
      expect((await renew(shared, randomUUID(), admin)).status).toBe(404);
      expect(await invitationRows(strangerShared)).toEqual(before);
    });

    it('answers 403 to members who are not admins and 400 for a malformed id', async () => {
      const created = (await create(shared, admin)).body as InvitationBody;
      const before = await invitationRows(shared);
      expect((await renew(shared, created.id, editor)).status).toBe(403);
      expect((await revoke(shared, created.id, editor)).status).toBe(403);
      expect(await invitationRows(shared)).toEqual(before);
      const malformed = await revoke(shared, 'abc', admin);
      expect(malformed.status).toBe(400);
      expect(malformed.body).toMatchObject({ code: ErrorCode.VALIDATION_FAILED });
    });

    it('answers 401 without a session and 403 without a CSRF token', async () => {
      const created = (await create(shared, admin)).body as InvitationBody;
      const before = await invitationRows(shared);
      const noCsrf = { ...SAME_ORIGIN, Cookie: cookieHeader(session[admin.id]!.token) };
      expect(
        (
          await request(server)
            .post(`${base(shared)}/${created.id}/renew`)
            .set(SAME_ORIGIN)
        ).status,
      ).toBe(401);
      expect(
        (
          await request(server)
            .delete(`${base(shared)}/${created.id}`)
            .set(SAME_ORIGIN)
        ).status,
      ).toBe(401);
      expect(
        (
          await request(server)
            .post(`${base(shared)}/${created.id}/renew`)
            .set(noCsrf)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(server)
            .delete(`${base(shared)}/${created.id}`)
            .set(noCsrf)
        ).status,
      ).toBe(403);
      expect(await invitationRows(shared)).toEqual(before);
    });
  });
});
