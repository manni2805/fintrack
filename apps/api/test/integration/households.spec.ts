import { ErrorCode, type HouseholdDetail, type HouseholdSummary } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

describe('list and create households (B17, B18)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let lena: SeededUser;
  let jonas: SeededUser;
  let lenaSession: BrowserSession;
  let jonasSession: BrowserSession;
  let together: string;
  let jonasOnly: string;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()));
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    lena = await seedUser(app, { email: 'lena@example.org', name: 'Lena Beispiel' });
    jonas = await seedUser(app, { email: 'jonas@example.org', name: 'Jonas Beispiel' });
    together = await seedHousehold(app, {
      name: 'Wir zwei',
      members: [
        { userId: jonas.id, role: 'admin', canEdit: true },
        { userId: lena.id, role: 'member', canEdit: true },
      ],
    });
    jonasOnly = await seedHousehold(app, {
      name: 'Werkstatt',
      members: [{ userId: jonas.id, role: 'admin' }],
    });
    lenaSession = await signIn(server, lena);
    jonasSession = await signIn(server, jonas);
  });

  afterAll(async () => {
    await app.close();
  });

  const list = (session: BrowserSession) =>
    request(server).get('/api/households').set('Cookie', cookieHeader(session.token));

  const create = (session: BrowserSession, body: unknown) =>
    request(server)
      .post('/api/households')
      .set(withSession(session))
      .send(body as object);

  const householdCount = async () =>
    (
      (await dataSource.query('SELECT count(*)::int AS count FROM household')) as {
        count: number;
      }[]
    )[0]!.count;

  describe('GET /api/households', () => {
    it('lists only the own households, the private one first, with role and member count', async () => {
      const response = await list(lenaSession);
      expect(response.status).toBe(200);
      expect(response.body as HouseholdSummary[]).toEqual([
        {
          id: lena.householdId,
          name: null,
          isPrivate: true,
          role: 'admin',
          canEdit: true,
          memberCount: 1,
          timeZone: 'Europe/Berlin',
        },
        {
          id: together,
          name: 'Wir zwei',
          isPrivate: false,
          role: 'member',
          canEdit: true,
          memberCount: 2,
          timeZone: 'Europe/Berlin',
        },
      ]);
      const ids = ((await list(jonasSession)).body as HouseholdSummary[]).map((h) => h.id);
      expect(ids).toEqual([jonas.householdId, together, jonasOnly]);
    });

    it('answers 401 without a session', async () => {
      const response = await request(server).get('/api/households');
      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
    });
  });

  describe('POST /api/households', () => {
    it('creates a shared household with the creator as admin and makes it active', async () => {
      const response = await create(lenaSession, { name: '  Urlaubskasse  ' });
      expect(response.status).toBe(201);
      const body = response.body as HouseholdDetail;
      expect(body).toEqual({
        id: expect.any(String) as string,
        name: 'Urlaubskasse',
        isPrivate: false,
        role: 'admin',
        canEdit: true,
        memberCount: 1,
        timeZone: 'Europe/Berlin',
        shareGoals: true,
        shareRates: true,
        shareBalances: true,
        shareExemption: true,
        createdAt: expect.any(String) as string,
      });
      expect(
        await dataSource.query(
          `SELECT m.user_id, m.role, m.can_edit, h.created_by, h.is_private
             FROM household_member m JOIN household h ON h.id = m.household_id
            WHERE h.id = $1`,
          [body.id],
        ),
      ).toEqual([
        { user_id: lena.id, role: 'admin', can_edit: true, created_by: lena.id, is_private: false },
      ]);
      const me = await request(server)
        .get('/api/auth/me')
        .set('Cookie', cookieHeader(lenaSession.token));
      expect(me.body).toMatchObject({ activeHouseholdId: body.id });
      expect(await auditEvents(app, 'household.created')).toEqual([
        {
          actor_user_id: lena.id,
          household_id: body.id,
          target_type: 'household',
          target_id: body.id,
          meta: {},
        },
      ]);
    });

    it('refuses a name the user already uses for a household, whatever the case', async () => {
      const before = await householdCount();
      const response = await create(lenaSession, { name: 'WIR ZWEI' });
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: { name: { code: 'HOUSEHOLD_NAME_TAKEN' } },
      });
      expect(await householdCount()).toBe(before);
      // Another user's household of that name does not count.
      expect((await create(lenaSession, { name: 'Werkstatt' })).status).toBe(201);
    });

    it('counts the variation selectors of emojis like the database: 30 code points fit', async () => {
      const name = `${'x'.repeat(28)}\u2764\uFE0F`;
      const response = await create(jonasSession, { name });
      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({ name });
    });

    it.each([
      ['no name', {}, 'name', 'IS_NOT_EMPTY'],
      ['an empty name', { name: '   ' }, 'name', 'IS_NOT_EMPTY'],
      ['a name over 30 characters', { name: 'x'.repeat(31) }, 'name', 'MAX_LENGTH'],
      [
        'a name of 31 code points that validator.js counts as 30',
        { name: `${'x'.repeat(29)}\u2764\uFE0F` },
        'name',
        'MAX_LENGTH',
      ],
      ['a name with a NUL', { name: 'Urlaubs\u0000kasse' }, 'name', 'MATCHES'],
      ['a name of two lines', { name: 'Urlaubs\nkasse' }, 'name', 'MATCHES'],
      ['a name that is not a string', { name: 42 }, 'name', 'IS_STRING'],
      ['a server-owned field', { name: 'Neu', isPrivate: true }, 'isPrivate', 'UNKNOWN_FIELD'],
    ])('answers 400 VALIDATION_FAILED for %s', async (_case, body, field, code) => {
      const before = await householdCount();
      const response = await create(jonasSession, body);
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: { [field]: { code } },
      });
      expect(await householdCount()).toBe(before);
    });

    it('answers 401 without a session and 403 without a CSRF token', async () => {
      const before = await householdCount();
      const anonymous = await request(server)
        .post('/api/households')
        .set(SAME_ORIGIN)
        .send({ name: 'Neu' });
      expect(anonymous.status).toBe(401);
      const noToken = await request(server)
        .post('/api/households')
        .set({ ...SAME_ORIGIN, Cookie: cookieHeader(jonasSession.token) })
        .send({ name: 'Neu' });
      expect(noToken.status).toBe(403);
      expect(noToken.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
      expect(await householdCount()).toBe(before);
    });
  });
});
