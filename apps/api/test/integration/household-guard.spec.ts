import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CurrentHousehold,
  HouseholdAction,
  type HouseholdContext,
} from '../../src/households/access/household-access.js';
import {
  type BrowserSession,
  SAME_ORIGIN,
  cookieHeader,
  createTestApp,
  createTestDatabase,
  seedUser,
  signIn,
  testConfig,
  withSession,
} from './support.js';

/** Routes that only exercise the central household guard (ADR 0011). */
@Controller('test/households')
class HouseholdGuardTestController {
  @Get(':hid')
  @HouseholdAction('household.read')
  read(@CurrentHousehold() household: HouseholdContext): HouseholdContext {
    return household;
  }

  @Get(':hid/goals')
  @HouseholdAction('goals.read')
  goals(@CurrentHousehold() household: HouseholdContext): { householdId: string } {
    return { householdId: household.householdId };
  }

  @Post(':hid/rename')
  @HttpCode(200)
  @HouseholdAction('household.rename')
  rename(@CurrentHousehold() household: HouseholdContext): { role: string } {
    return { role: household.membership.role };
  }

  /** A household route someone forgot to declare: the guard refuses it. */
  @Get(':hid/undeclared')
  undeclared(): string {
    return 'should never be reached';
  }
}

describe('central household guard (ADR 0011)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let adminSession: BrowserSession;
  let viewerSession: BrowserSession;
  let strangerSession: BrowserSession;
  let shared: string;
  let adminId: string;
  let strangerPrivate: string;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [
      HouseholdGuardTestController,
    ]);
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    const admin = await seedUser(app, { email: 'admin@example.org' });
    const viewer = await seedUser(app, { email: 'viewer@example.org' });
    const stranger = await seedUser(app, { email: 'stranger@example.org' });
    adminId = admin.id;
    strangerPrivate = stranger.householdId;
    shared = randomUUID();
    await dataSource.query(
      `INSERT INTO household (id, name, is_private, share_goals, created_by)
       VALUES ($1, 'Wir zwei', false, false, $2)`,
      [shared, admin.id],
    );
    await dataSource.query(
      `INSERT INTO household_member (household_id, user_id, role, can_edit)
       VALUES ($1, $2, 'admin', false), ($1, $3, 'member', false)`,
      [shared, admin.id, viewer.id],
    );
    adminSession = await signIn(server, admin);
    viewerSession = await signIn(server, viewer);
    strangerSession = await signIn(server, stranger);
  });

  afterAll(async () => {
    await app.close();
  });

  const get = (path: string, session: BrowserSession) =>
    request(server).get(path).set('Cookie', cookieHeader(session.token));

  it('hands the membership of the signed-in user to the route', async () => {
    const response = await get(`/api/test/households/${shared}`, adminSession);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      householdId: shared,
      userId: adminId,
      membership: {
        isPrivate: false,
        role: 'admin',
        canEdit: false,
        shareGoals: false,
        shareRates: true,
        shareBalances: true,
        shareExemption: true,
      },
    });
  });

  it.each([
    ['a household of someone else', () => strangerPrivate],
    ['an unknown household', () => randomUUID()],
    ['an id that is not a UUID', () => 'not-a-uuid'],
  ])('answers 404 NOT_FOUND for %s', async (_case, hid) => {
    const response = await get(`/api/test/households/${hid()}`, adminSession);
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
  });

  it('answers 404 for a member of another household, never 403', async () => {
    const read = await get(`/api/test/households/${shared}`, strangerSession);
    expect(read.status).toBe(404);
    const write = await request(server)
      .post(`/api/test/households/${shared}/rename`)
      .set(withSession(strangerSession));
    expect(write.status).toBe(404);
    expect(write.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
  });

  it('answers 403 FORBIDDEN for an action the member may not take', async () => {
    const response = await request(server)
      .post(`/api/test/households/${shared}/rename`)
      .set(withSession(viewerSession));
    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: ErrorCode.FORBIDDEN });
    const allowed = await request(server)
      .post(`/api/test/households/${shared}/rename`)
      .set(withSession(adminSession));
    expect(allowed.status).toBe(200);
    expect(allowed.body).toEqual({ role: 'admin' });
  });

  it('answers 404 for an area that is not shared with the member', async () => {
    expect((await get(`/api/test/households/${shared}/goals`, viewerSession)).status).toBe(404);
    expect((await get(`/api/test/households/${shared}/goals`, adminSession)).status).toBe(200);
  });

  it('answers 401 without a session, before looking at the household', async () => {
    const response = await request(server).get(`/api/test/households/${shared}`);
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
  });

  it('checks the CSRF token before the household', async () => {
    const response = await request(server)
      .post(`/api/test/households/${shared}/rename`)
      .set({ ...SAME_ORIGIN, Cookie: cookieHeader(strangerSession.token) });
    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
  });

  it('refuses a household route without a declared action (fail closed)', async () => {
    const response = await get(`/api/test/households/${shared}/undeclared`, adminSession);
    expect(response.status).toBe(500);
    expect(response.body).toMatchObject({ code: ErrorCode.INTERNAL_ERROR });
  });
});
