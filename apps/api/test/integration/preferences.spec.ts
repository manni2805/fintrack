import { randomUUID } from 'node:crypto';
import { DEFAULT_NOTIFICATION_PREFERENCES, DEFAULT_PAGE_VIEWS, ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type BrowserSession,
  SAME_ORIGIN,
  type SeededUser,
  createTestApp,
  createTestDatabase,
  cookieHeader,
  fetchCsrf,
  seedUser,
  signIn,
  testConfig,
  withSession,
} from './support.js';

let ipCounter = 0;
const clientIp = () => `192.0.2.${++ipCounter}`;

describe('own preferences and profile (S15, S16, B17)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), []);
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  /** A shared household with the given members (the first is its admin). */
  const sharedHousehold = async (...members: SeededUser[]): Promise<string> => {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO household (id, name, is_private, created_by) VALUES ($1, 'Familie', false, $2)`,
      [id, members[0]!.id],
    );
    for (const [index, member] of members.entries()) {
      await dataSource.query(
        `INSERT INTO household_member (household_id, user_id, role, can_edit) VALUES ($1, $2, $3, true)`,
        [id, member.id, index === 0 ? 'admin' : 'member'],
      );
    }
    return id;
  };

  const getPreferences = (session: BrowserSession) =>
    request(server).get('/api/me/preferences').set('Cookie', cookieHeader(session.token));

  const patchPreferences = (session: BrowserSession, body: Record<string, unknown>) =>
    request(server).patch('/api/me/preferences').set(withSession(session)).send(body);

  const patchMe = (session: BrowserSession, body: Record<string, unknown>) =>
    request(server).patch('/api/me').set(withSession(session)).send(body);

  describe('GET /api/me/preferences', () => {
    it('returns the defaults of a new account', async () => {
      const user = await seedUser(app, { email: 'defaults@example.org' });
      const session = await signIn(server, user, clientIp());
      const response = await getPreferences(session);
      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).toEqual({
        activeHouseholdId: user.householdId,
        theme: 'system',
        accent: 'petrol',
        palette: 'standard',
        language: null,
        notifications: DEFAULT_NOTIFICATION_PREFERENCES,
        pageViews: { [user.householdId]: DEFAULT_PAGE_VIEWS },
      });
    });

    it('needs a signed-in session', async () => {
      const pre = await fetchCsrf(server, { ip: clientIp() });
      const response = await getPreferences(pre);
      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
    });
  });

  describe('PATCH /api/me/preferences', () => {
    it('changes only the given fields and returns all of them', async () => {
      const user = await seedUser(app, { email: 'patch@example.org' });
      const session = await signIn(server, user, clientIp());
      const response = await patchPreferences(session, { theme: 'dark', accent: 'berry' });
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        activeHouseholdId: user.householdId,
        theme: 'dark',
        accent: 'berry',
        palette: 'standard',
        language: null,
        notifications: DEFAULT_NOTIFICATION_PREFERENCES,
        pageViews: { [user.householdId]: DEFAULT_PAGE_VIEWS },
      });
      const second = await patchPreferences(session, { palette: 'soft', language: 'en' });
      expect(second.body).toEqual({
        activeHouseholdId: user.householdId,
        theme: 'dark',
        accent: 'berry',
        palette: 'soft',
        language: 'en',
        notifications: DEFAULT_NOTIFICATION_PREFERENCES,
        pageViews: { [user.householdId]: DEFAULT_PAGE_VIEWS },
      });
      expect((await getPreferences(session)).body).toEqual(second.body);
      const me = await request(server)
        .get('/api/auth/me')
        .set('Cookie', cookieHeader(session.token));
      expect(me.body.preferences).toEqual({
        theme: 'dark',
        accent: 'berry',
        palette: 'soft',
        language: 'en',
      });
    });

    it('switches to a household the user belongs to', async () => {
      const user = await seedUser(app, { email: 'switch@example.org' });
      const partner = await seedUser(app, { email: 'switch-partner@example.org' });
      const household = await sharedHousehold(partner, user);
      const session = await signIn(server, user, clientIp());
      const response = await patchPreferences(session, { activeHouseholdId: household });
      expect(response.status).toBe(200);
      expect(response.body.activeHouseholdId).toBe(household);
      const me = await request(server)
        .get('/api/auth/me')
        .set('Cookie', cookieHeader(session.token));
      expect(me.body.activeHouseholdId).toBe(household);
    });

    it("answers 404 for another user's household and keeps the active one", async () => {
      const user = await seedUser(app, { email: 'foreign@example.org' });
      const stranger = await seedUser(app, { email: 'foreign-stranger@example.org' });
      const theirShared = await sharedHousehold(stranger);
      const session = await signIn(server, user, clientIp());
      const texts: string[] = [];
      for (const id of [stranger.householdId, theirShared, randomUUID()]) {
        const response = await patchPreferences(session, { activeHouseholdId: id, theme: 'dark' });
        expect(response.status).toBe(404);
        expect(response.body).toEqual({
          type: 'about:blank',
          title: 'Not Found',
          status: 404,
          code: ErrorCode.NOT_FOUND,
          params: {},
        });
        texts.push(response.text);
      }
      expect(new Set(texts).size).toBe(1);
      expect((await getPreferences(session)).body).toMatchObject({
        activeHouseholdId: user.householdId,
        theme: 'system',
      });
    });

    it.each([
      [{ theme: 'neon' }, 'theme', 'IS_IN'],
      [{ accent: 'green' }, 'accent', 'IS_IN'],
      [{ palette: 'loud' }, 'palette', 'IS_IN'],
      [{ language: 'fr' }, 'language', 'IS_IN'],
      [{ language: null }, 'language', 'IS_IN'],
      [{ activeHouseholdId: 'not-a-uuid' }, 'activeHouseholdId', 'IS_UUID'],
      [{ activeHouseholdId: null }, 'activeHouseholdId', 'IS_UUID'],
      [{ notifications: { email: true } }, 'notifications.email', 'UNKNOWN_FIELD'],
      [{ userId: randomUUID() }, 'userId', 'UNKNOWN_FIELD'],
    ])('rejects %j', async (body, field, code) => {
      const user = await seedUser(app, { email: `reject-${++ipCounter}@example.org` });
      const session = await signIn(server, user, clientIp());
      const response = await patchPreferences(session, body);
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: { [field]: { code } },
      });
    });

    it('needs a signed-in session and the CSRF token', async () => {
      const pre = await fetchCsrf(server, { ip: clientIp() });
      expect((await patchPreferences(pre, { theme: 'dark' })).status).toBe(401);
      const user = await seedUser(app, { email: 'preferences-csrf@example.org' });
      const session = await signIn(server, user, clientIp());
      const response = await request(server)
        .patch('/api/me/preferences')
        .set({ ...SAME_ORIGIN, Cookie: cookieHeader(session.token) })
        .send({ theme: 'dark' });
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
    });
  });

  describe('PATCH /api/me', () => {
    it('changes the display name, trimmed, and returns the user', async () => {
      const user = await seedUser(app, { email: 'rename@example.org' });
      const session = await signIn(server, user, clientIp());
      const response = await patchMe(session, { name: '  Erika Mustermann  ' });
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        id: user.id,
        name: 'Erika Mustermann',
        email: 'rename@example.org',
        isInstanceAdmin: false,
      });
      const [row] = await dataSource.query('SELECT name FROM app_user WHERE id = $1', [user.id]);
      expect(row.name).toBe('Erika Mustermann');
    });

    it('changes only the own name', async () => {
      const user = await seedUser(app, { email: 'own-name@example.org' });
      const other = await seedUser(app, {
        email: 'own-name-other@example.org',
        name: 'Unverändert',
      });
      const session = await signIn(server, user, clientIp());
      expect((await patchMe(session, { name: 'Neu' })).status).toBe(200);
      const [row] = await dataSource.query('SELECT name FROM app_user WHERE id = $1', [other.id]);
      expect(row.name).toBe('Unverändert');
    });

    it.each([
      [{ name: '   ' }, 'name', 'IS_NOT_EMPTY'],
      [{ name: 'n'.repeat(101) }, 'name', 'MAX_LENGTH'],
      [{ name: `${'n'.repeat(99)}\u2764\uFE0F` }, 'name', 'MAX_LENGTH'],
      [{ name: 'Erika\u0000Muster' }, 'name', 'MATCHES'],
      [{}, 'name', 'IS_NOT_EMPTY'],
      [{ name: 'Neu', email: 'other@example.org' }, 'email', 'UNKNOWN_FIELD'],
      [{ name: 'Neu', isInstanceAdmin: true }, 'isInstanceAdmin', 'UNKNOWN_FIELD'],
    ])('rejects %j', async (body, field, code) => {
      const user = await seedUser(app, { email: `name-${++ipCounter}@example.org` });
      const session = await signIn(server, user, clientIp());
      const response = await patchMe(session, body);
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: { [field]: { code } },
      });
      const [row] = await dataSource.query(
        `SELECT name, EXISTS (SELECT 1 FROM instance_settings WHERE admin_user_id = $1) AS administrator
           FROM app_user WHERE id = $1`,
        [user.id],
      );
      expect(row).toEqual({ name: 'Max Mustermann', administrator: false });
    });

    it('needs a signed-in session and the CSRF token', async () => {
      const pre = await fetchCsrf(server, { ip: clientIp() });
      expect((await patchMe(pre, { name: 'Neu' })).status).toBe(401);
      const user = await seedUser(app, { email: 'name-csrf@example.org' });
      const session = await signIn(server, user, clientIp());
      const response = await request(server)
        .patch('/api/me')
        .set({ ...SAME_ORIGIN, Cookie: cookieHeader(session.token) })
        .send({ name: 'Neu' });
      expect(response.status).toBe(403);
    });
  });
});
