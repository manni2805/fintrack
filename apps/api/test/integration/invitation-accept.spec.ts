import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HouseholdInvitationsService } from '../../src/households/household-invitations.service.js';
import {
  type BrowserSession,
  SAME_ORIGIN,
  type SeededUser,
  TestClock,
  auditEvents,
  cookieHeader,
  createAppInvitation,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedHousehold,
  seedUser,
  signIn,
  testConfig,
  withSession,
} from './support.js';

let ipCounter = 0;
const clientIp = () => `203.0.113.${++ipCounter}`;

describe('preview and accept household invitations (A05)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  const clock = new TestClock(new Date('2026-12-10T08:00:00.000Z'));
  let admin: SeededUser;
  let lena: SeededUser;
  let stranger: SeededUser;
  const session: Record<string, BrowserSession> = {};
  let shared: string;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    admin = await seedUser(app, { email: 'admin@example.org', name: 'Anna Admin' });
    lena = await seedUser(app, { email: 'lena@example.org', name: 'Lena Beispiel' });
    stranger = await seedUser(app, { email: 'stranger@example.org' });
    for (const user of [admin, lena, stranger]) session[user.id] = await signIn(server, user);
  });

  beforeEach(async () => {
    shared = await seedHousehold(app, {
      name: 'Wir zwei',
      members: [{ userId: admin.id, role: 'admin', canEdit: true }],
    });
    await dataSource.query('DELETE FROM rate_limit_counter');
    await dataSource.query(
      `UPDATE instance_settings SET registration_mode = 'invite', household_invite_signup = false`,
    );
  });

  afterAll(async () => {
    await app.close();
  });

  const invite = async (canEdit = true, hid = shared) =>
    (await app.get(HouseholdInvitationsService).create(hid, admin.id, { canEdit })).token;

  /** Moves the pending invitations of the household 8 days into the past. */
  const expirePending = () =>
    dataSource.query(
      `UPDATE household_invitation
          SET created_at = created_at - interval '8 days', expires_at = expires_at - interval '8 days'
        WHERE household_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL`,
      [shared],
    );

  const preview = async (token: string) => {
    const ip = clientIp();
    const pre = await fetchCsrf(server, { ip });
    return request(server)
      .post('/api/invitations/preview')
      .set(withSession(pre, ip))
      .send({ token });
  };

  const accept = (user: SeededUser, token: unknown) =>
    request(server)
      .post('/api/invitations/accept')
      .set(withSession(session[user.id]!))
      .send({ token });

  const members = async (hid: string) =>
    (
      (await dataSource.query(
        'SELECT user_id, role, can_edit FROM household_member WHERE household_id = $1 ORDER BY joined_at',
        [hid],
      )) as { user_id: string; role: string; can_edit: boolean }[]
    ).map((row) => `${row.user_id}:${row.role}:${row.can_edit}`);

  describe('POST /api/invitations/preview', () => {
    it('shows household name, inviter and permission, never the token holder', async () => {
      const response = await preview(await invite(true));
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        kind: 'household',
        expiresAt: '2026-12-17T08:00:00.000Z',
        boundToEmail: false,
        signupAllowed: false,
        household: { name: 'Wir zwei', inviterName: 'Anna Admin', canEdit: true },
      });
    });

    it('allows sign-up in open mode, and in invite or closed mode only with household_invite_signup', async () => {
      const token = await invite(false);
      const cases: [string, boolean, boolean][] = [
        ['open', false, true],
        ['invite', false, false],
        ['invite', true, true],
        ['closed', false, false],
        ['closed', true, true],
      ];
      for (const [mode, flag, allowed] of cases) {
        await dataSource.query(
          'UPDATE instance_settings SET registration_mode = $1, household_invite_signup = $2',
          [mode, flag],
        );
        expect((await preview(token)).body).toMatchObject({ signupAllowed: allowed });
      }
    });

    it('keeps app invitations as they were, with household null', async () => {
      const { token } = await createAppInvitation(app);
      expect((await preview(token)).body).toMatchObject({ kind: 'app', household: null });
    });

    it('answers 404 INVITATION_INVALID for a used, revoked or expired household invitation', async () => {
      const used = await invite();
      expect((await accept(lena, used)).status).toBe(200);
      const revoked = await invite();
      await dataSource.query(
        'UPDATE household_invitation SET revoked_at = now() WHERE household_id = $1 AND accepted_at IS NULL',
        [shared],
      );
      const expired = await invite();
      await expirePending();
      for (const token of [used, revoked, expired]) {
        const response = await preview(token);
        expect(response.status).toBe(404);
        expect(response.body).toMatchObject({ code: ErrorCode.INVITATION_INVALID });
      }
    });
  });

  describe('POST /api/invitations/accept', () => {
    it('joins the household with the invited permission and makes it active', async () => {
      const token = await invite(false);
      const response = await accept(lena, token);
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        id: shared,
        name: 'Wir zwei',
        isPrivate: false,
        role: 'member',
        canEdit: false,
        memberCount: 2,
        timeZone: 'Europe/Berlin',
      });
      expect(await members(shared)).toEqual([`${admin.id}:admin:true`, `${lena.id}:member:false`]);
      const me = await request(server)
        .get('/api/auth/me')
        .set('Cookie', cookieHeader(session[lena.id]!.token));
      expect(me.body).toMatchObject({ activeHouseholdId: shared });
      const [row] = (await dataSource.query(
        'SELECT id, accepted_by, accepted_at FROM household_invitation WHERE household_id = $1',
        [shared],
      )) as { id: string; accepted_by: string; accepted_at: Date }[];
      expect(row).toMatchObject({ accepted_by: lena.id, accepted_at: clock.now() });
      const events = (await auditEvents(app, 'invitation.household.accepted')).filter(
        (e) => e.household_id === shared,
      );
      expect(events).toEqual([
        {
          actor_user_id: lena.id,
          household_id: shared,
          target_type: 'household_invitation',
          target_id: row!.id,
          meta: { via: 'link' },
        },
      ]);
    });

    it('uses a token only once', async () => {
      const token = await invite();
      expect((await accept(lena, token)).status).toBe(200);
      const again = await accept(stranger, token);
      expect(again.status).toBe(404);
      expect(again.body).toMatchObject({ code: ErrorCode.INVITATION_INVALID });
      expect(await members(shared)).toHaveLength(2);
    });

    it('answers 409 ALREADY_MEMBER to a member and leaves the invitation usable', async () => {
      const token = await invite();
      const response = await accept(admin, token);
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: ErrorCode.ALREADY_MEMBER });
      expect((await accept(lena, token)).status).toBe(200);
    });

    it('answers 403 INVITATION_EMAIL_MISMATCH for an invitation bound to another address', async () => {
      const token = await invite();
      await dataSource.query(
        `UPDATE household_invitation SET via = 'email', email = 'LENA@example.org' WHERE household_id = $1`,
        [shared],
      );
      const mismatch = await accept(stranger, token);
      expect(mismatch.status).toBe(403);
      expect(mismatch.body).toMatchObject({ code: ErrorCode.INVITATION_EMAIL_MISMATCH });
      expect(await members(shared)).toHaveLength(1);
      // The invited address, in any case, accepts it.
      expect((await accept(lena, token)).status).toBe(200);
    });

    it('answers 404 for unknown, revoked and expired tokens and for app invitations', async () => {
      const revoked = await invite();
      await dataSource.query('UPDATE household_invitation SET revoked_at = now()');
      const expired = await invite();
      await expirePending();
      const { token: appToken } = await createAppInvitation(app);
      for (const token of [revoked, expired, appToken, 'A'.repeat(43)]) {
        const response = await accept(lena, token);
        expect(response.status).toBe(404);
        expect(response.body).toMatchObject({ code: ErrorCode.INVITATION_INVALID });
      }
      expect(await members(shared)).toHaveLength(1);
    });

    it('answers 400 for a malformed token', async () => {
      const response = await accept(lena, 'short');
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: ErrorCode.VALIDATION_FAILED });
    });

    it('answers 401 signed out and 403 without a CSRF token, and keeps the invitation', async () => {
      const token = await invite();
      const pre = await fetchCsrf(server);
      const signedOut = await request(server)
        .post('/api/invitations/accept')
        .set(withSession(pre))
        .send({ token });
      expect(signedOut.status).toBe(401);
      const noToken = await request(server)
        .post('/api/invitations/accept')
        .set({ ...SAME_ORIGIN, Cookie: cookieHeader(session[lena.id]!.token) })
        .send({ token });
      expect(noToken.status).toBe(403);
      expect(await members(shared)).toHaveLength(1);
      expect((await accept(lena, token)).status).toBe(200);
    });

    it('limits accepting to 20 attempts per 15 minutes per account', async () => {
      for (let i = 0; i < 20; i++)
        expect((await accept(stranger, 'B'.repeat(43))).status).toBe(404);
      const limited = await accept(stranger, await invite());
      expect(limited.status).toBe(429);
      expect(limited.body).toMatchObject({ code: ErrorCode.RATE_LIMITED });
      expect(await members(shared)).toHaveLength(1);
    });
  });
});
