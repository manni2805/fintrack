import { ErrorCode, type MeResponse, type RegistrationMode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HouseholdInvitationsService } from '../../src/households/household-invitations.service.js';
import {
  type SeededUser,
  auditEvents,
  cookieHeader,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedHousehold,
  seedUser,
  sessionCookieOf,
  testConfig,
  withSession,
} from './support.js';

let ipCounter = 0;
const clientIp = () => `192.0.2.${++ipCounter}`;

const person = (email: string) => ({
  name: 'Jonas Beispiel',
  email,
  password: 'ein langer Satz als Passwort',
  language: 'de',
});

describe('sign up with a household invitation (ADR 0010, A05)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let admin: SeededUser;
  let shared: string;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()));
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    admin = await seedUser(app, { email: 'admin@example.org' });
  });

  beforeEach(async () => {
    shared = await seedHousehold(app, {
      name: 'Wir zwei',
      members: [{ userId: admin.id, role: 'admin', canEdit: true }],
    });
  });

  afterAll(async () => {
    await app.close();
  });

  const settings = (mode: RegistrationMode, householdInviteSignup: boolean) =>
    dataSource.query(
      'UPDATE instance_settings SET registration_mode = $1, household_invite_signup = $2',
      [mode, householdInviteSignup],
    );

  const invite = async (canEdit = true) => {
    const created = await app
      .get(HouseholdInvitationsService)
      .create(shared, admin.id, { canEdit });
    return created;
  };

  const register = async (body: Record<string, unknown>) => {
    const ip = clientIp();
    const pre = await fetchCsrf(server, { ip });
    return request(server).post('/api/auth/register').set(withSession(pre, ip)).send(body);
  };

  const accepted = async (id: string) =>
    (
      (await dataSource.query(
        'SELECT accepted_by, accepted_at IS NOT NULL AS used FROM household_invitation WHERE id = $1',
        [id],
      )) as { accepted_by: string | null; used: boolean }[]
    )[0]!;

  const userCount = async (email: string) =>
    (
      (await dataSource.query(
        'SELECT count(*)::int AS count FROM app_user WHERE email = CAST($1 AS citext)',
        [email],
      )) as { count: number }[]
    )[0]!.count;

  it.each([
    ['open', false],
    ['open', true],
    ['invite', true],
    ['closed', true],
  ] as const)(
    'in %s mode with household_invite_signup %s: signs up and joins the household',
    async (mode, flag) => {
      await settings(mode, flag);
      const invitation = await invite(false);
      const email = `${mode}-${String(flag)}@example.org`;
      const response = await register({ ...person(email), invitationToken: invitation.token });
      expect(response.status).toBe(200);
      const me = (
        await request(server)
          .get('/api/auth/me')
          .set('Cookie', cookieHeader(sessionCookieOf(response)!))
      ).body as MeResponse;
      expect(me.households).toEqual([
        {
          id: expect.any(String) as string,
          name: null,
          isPrivate: true,
          role: 'admin',
          canEdit: true,
          timeZone: 'Europe/Berlin',
        },
        {
          id: shared,
          name: 'Wir zwei',
          isPrivate: false,
          role: 'member',
          canEdit: false,
          timeZone: 'Europe/Berlin',
        },
      ]);
      expect(me.activeHouseholdId).toBe(shared);
      expect(await accepted(invitation.id)).toEqual({ accepted_by: me.user.id, used: true });
      const signUp = (await auditEvents(app, 'auth.signUp')).find(
        (event) => event.actor_user_id === me.user.id,
      );
      expect(signUp).toMatchObject({
        household_id: shared,
        target_type: 'household_invitation',
        target_id: invitation.id,
        meta: { via: 'householdInvitation' },
      });
      const acceptedEvent = (await auditEvents(app, 'invitation.household.accepted')).find(
        (event) => event.actor_user_id === me.user.id,
      );
      expect(acceptedEvent).toMatchObject({ household_id: shared, target_id: invitation.id });
    },
  );

  it.each(['invite', 'closed'] as const)(
    'in %s mode without household_invite_signup: 403 REGISTRATION_CLOSED, the invitation stays',
    async (mode) => {
      await settings(mode, false);
      const invitation = await invite();
      const response = await register({
        ...person(`refused-${mode}@example.org`),
        invitationToken: invitation.token,
      });
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ErrorCode.REGISTRATION_CLOSED });
      expect(await userCount(`refused-${mode}@example.org`)).toBe(0);
      expect(await accepted(invitation.id)).toEqual({ accepted_by: null, used: false });
    },
  );

  it('answers 403 INVITATION_EMAIL_MISMATCH for an invitation bound to another address', async () => {
    await settings('open', false);
    const invitation = await invite();
    await dataSource.query(
      `UPDATE household_invitation SET via = 'email', email = 'invited@example.org' WHERE id = $1`,
      [invitation.id],
    );
    const response = await register({
      ...person('someone-else@example.org'),
      invitationToken: invitation.token,
    });
    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: ErrorCode.INVITATION_EMAIL_MISMATCH });
    expect(await accepted(invitation.id)).toEqual({ accepted_by: null, used: false });
    const ok = await register({
      ...person('INVITED@example.org'),
      invitationToken: invitation.token,
    });
    expect(ok.status).toBe(200);
  });

  it('answers 404 INVITATION_INVALID for a used or revoked household invitation', async () => {
    await settings('closed', true);
    const used = await invite();
    expect(
      (await register({ ...person('first@example.org'), invitationToken: used.token })).status,
    ).toBe(200);
    const revoked = await invite();
    await dataSource.query('UPDATE household_invitation SET revoked_at = now() WHERE id = $1', [
      revoked.id,
    ]);
    for (const [email, token] of [
      ['second@example.org', used.token],
      ['third@example.org', revoked.token],
    ] as const) {
      const response = await register({ ...person(email), invitationToken: token });
      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: ErrorCode.INVITATION_INVALID });
      expect(await userCount(email)).toBe(0);
    }
  });

  it('keeps the invitation when the address already has an account (409 EMAIL_TAKEN)', async () => {
    await settings('open', false);
    const invitation = await invite();
    const response = await register({
      ...person('admin@example.org'),
      invitationToken: invitation.token,
    });
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ code: ErrorCode.EMAIL_TAKEN });
    expect(await accepted(invitation.id)).toEqual({ accepted_by: null, used: false });
  });

  it('lets exactly one of two simultaneous sign-ups with the same invitation succeed', async () => {
    await settings('invite', true);
    const invitation = await invite();
    const results = await Promise.all([
      register({ ...person('race-a@example.org'), invitationToken: invitation.token }),
      register({ ...person('race-b@example.org'), invitationToken: invitation.token }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 404]);
    expect((await userCount('race-a@example.org')) + (await userCount('race-b@example.org'))).toBe(
      1,
    );
    const [row] = (await dataSource.query(
      'SELECT count(*)::int AS count FROM household_member WHERE household_id = $1',
      [shared],
    )) as { count: number }[];
    expect(row!.count).toBe(2);
  });
});
