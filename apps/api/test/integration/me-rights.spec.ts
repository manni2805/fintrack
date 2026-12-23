import {
  ErrorCode,
  type HouseholdMembership,
  type MeResponse,
  type PreferencesResponse,
  canPerform,
} from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type BrowserSession,
  type SeededUser,
  cookieHeader,
  createTestApp,
  createTestDatabase,
  seedHousehold,
  seedUser,
  signIn,
  testConfig,
  withSession,
} from './support.js';

const ALL_SHARED = {
  shareGoals: true,
  shareRates: true,
  shareBalances: true,
  shareExemption: true,
};

/** `activeMembership` of `GET /api/auth/me`: what the web app decides the user's rights with. */
describe('the rights in the active household (GET /api/auth/me, ADR 0011)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let lena: SeededUser;
  let jonas: SeededUser;
  let lenaSession: BrowserSession;
  let shared: string;
  let foreign: string;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()));
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    lena = await seedUser(app, { email: 'lena@example.org', name: 'Lena Beispiel' });
    jonas = await seedUser(app, { email: 'jonas@example.org', name: 'Jonas Beispiel' });
    lenaSession = await signIn(server, lena);
  });

  beforeEach(async () => {
    shared = await seedHousehold(app, {
      members: [{ userId: jonas.id, role: 'admin', canEdit: true }, { userId: lena.id }],
      sharing: { balances: false, exemption: false },
    });
    foreign = await seedHousehold(app, { members: [{ userId: jonas.id, role: 'admin' }] });
  });

  afterAll(async () => {
    await app.close();
  });

  const me = async (): Promise<MeResponse> => {
    const response = await request(server)
      .get('/api/auth/me')
      .set('Cookie', cookieHeader(lenaSession.token));
    expect(response.status).toBe(200);
    return response.body as MeResponse;
  };
  const activate = async (id: string) => {
    const response = await request(server)
      .patch('/api/me/preferences')
      .set(withSession(lenaSession))
      .send({ activeHouseholdId: id });
    expect(response.status).toBe(200);
    expect((response.body as PreferencesResponse).activeHouseholdId).toBe(id);
  };
  const accountsStatus = async () =>
    (
      await request(server)
        .get(`/api/households/${shared}/accounts`)
        .set('Cookie', cookieHeader(lenaSession.token))
    ).status;

  it('answers the private household with everything in it', async () => {
    await activate(lena.householdId);
    expect((await me()).activeMembership).toEqual({
      householdId: lena.householdId,
      isPrivate: true,
      role: 'admin',
      canEdit: true,
      ...ALL_SHARED,
    });
  });

  it('answers role, "can edit" and switches of a member without the balances', async () => {
    await activate(shared);
    const { activeMembership } = await me();
    expect(activeMembership).toEqual({
      householdId: shared,
      isPrivate: false,
      role: 'member',
      canEdit: false,
      ...ALL_SHARED,
      shareBalances: false,
      shareExemption: false,
    });
    // The policy says with it what the guard does.
    expect(canPerform(activeMembership as HouseholdMembership, 'accounts.read')).toBe(false);
    expect(await accountsStatus()).toBe(404);
  });

  it('follows a switch, the role and "can edit" at the next request', async () => {
    await activate(shared);
    await dataSource.query('UPDATE household SET share_balances = true WHERE id = $1', [shared]);
    const open = (await me()).activeMembership as HouseholdMembership;
    expect(open).toMatchObject({ role: 'member', canEdit: false, shareBalances: true });
    expect(canPerform(open, 'accounts.read')).toBe(true);
    expect(await accountsStatus()).toBe(200);

    await dataSource.query(
      `UPDATE household_member SET role = 'admin', can_edit = true
        WHERE household_id = $1 AND user_id = $2`,
      [shared, lena.id],
    );
    expect((await me()).activeMembership).toMatchObject({ role: 'admin', canEdit: true });
  });

  it('tells the switches of the active household only, and nothing of a foreign one', async () => {
    await activate(lena.householdId);
    const answer = await me();
    expect(answer.households.map(({ id }) => id)).toContain(shared);
    for (const household of answer.households) {
      expect(Object.keys(household).sort()).toEqual([
        'canEdit',
        'id',
        'isPrivate',
        'name',
        'role',
        'timeZone',
      ]);
    }
    expect(answer.activeMembership?.householdId).toBe(lena.householdId);
    expect(JSON.stringify(answer)).not.toContain(foreign);
  });

  it('never answers the rights in a household the user has left', async () => {
    await dataSource.query(
      'UPDATE user_preferences SET active_household_id = $1 WHERE user_id = $2',
      [foreign, lena.id],
    );
    const answer = await me();
    expect(answer.activeHouseholdId).toBe(lena.householdId);
    expect(answer.activeMembership?.householdId).toBe(lena.householdId);
    expect(JSON.stringify(answer)).not.toContain(foreign);
  });

  it('answers null without an active household', async () => {
    const alone = await seedUser(app, { email: 'alone@example.org', name: 'Ohne Haushalt' });
    const session = await signIn(server, alone);
    await dataSource.query('DELETE FROM household_member WHERE user_id = $1', [alone.id]);
    const response = await request(server)
      .get('/api/auth/me')
      .set('Cookie', cookieHeader(session.token));
    expect(response.body).toMatchObject({
      households: [],
      activeHouseholdId: null,
      activeMembership: null,
    });
  });

  it('answers 401 without a session, and no rights', async () => {
    const response = await request(server).get('/api/auth/me');
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
    expect(response.text).not.toContain('activeMembership');
  });
});
