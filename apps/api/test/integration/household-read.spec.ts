import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
} from './support.js';

describe('read a household and its members (S13, B22)', () => {
  let app: NestExpressApplication;
  let server: App;
  let anna: SeededUser;
  let ben: SeededUser;
  let carla: SeededUser;
  let annaSession: BrowserSession;
  let benSession: BrowserSession;
  let carlaSession: BrowserSession;
  let shared: string;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()));
    server = app.getHttpServer() as App;
    anna = await seedUser(app, { email: 'anna@example.org', name: 'Anna Beispiel' });
    ben = await seedUser(app, { email: 'ben@example.org', name: 'Ben Beispiel' });
    carla = await seedUser(app, { email: 'carla@example.org', name: 'Carla Beispiel' });
    shared = await seedHousehold(app, {
      name: 'Wir zwei',
      members: [
        { userId: anna.id, role: 'admin', canEdit: true },
        { userId: ben.id, role: 'member', canEdit: false },
      ],
      sharing: { rates: false },
    });
    annaSession = await signIn(server, anna);
    benSession = await signIn(server, ben);
    carlaSession = await signIn(server, carla);
  });

  afterAll(async () => {
    await app.close();
  });

  const get = (path: string, session?: BrowserSession) => {
    const call = request(server).get(path);
    return session === undefined ? call : call.set('Cookie', cookieHeader(session.token));
  };

  describe('GET /api/households/:hid', () => {
    it('returns the household with the sharing switches and the own role', async () => {
      const response = await get(`/api/households/${shared}`, benSession);
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        id: shared,
        name: 'Wir zwei',
        isPrivate: false,
        role: 'member',
        canEdit: false,
        memberCount: 2,
        timeZone: 'Europe/Berlin',
        shareGoals: true,
        shareRates: false,
        shareBalances: true,
        shareExemption: true,
        createdAt: expect.any(String) as string,
      });
    });

    it('returns the private household without a name', async () => {
      const response = await get(`/api/households/${carla.householdId}`, carlaSession);
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ name: null, isPrivate: true, role: 'admin' });
    });

    it.each([
      ['a household of someone else', () => shared],
      ['a private household of someone else', () => anna.householdId],
      ['an unknown household', () => randomUUID()],
      ['an id that is not a UUID', () => 'abc'],
    ])('answers 404 NOT_FOUND for %s', async (_case, hid) => {
      const response = await get(`/api/households/${hid()}`, carlaSession);
      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
    });

    it('answers 401 without a session', async () => {
      const response = await get(`/api/households/${shared}`);
      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
    });
  });

  describe('GET /api/households/:hid/members', () => {
    it('lists the members in the order they joined, with e-mail addresses for admins', async () => {
      const response = await get(`/api/households/${shared}/members`, annaSession);
      expect(response.status).toBe(200);
      expect(response.body).toEqual([
        {
          userId: anna.id,
          name: 'Anna Beispiel',
          email: 'anna@example.org',
          role: 'admin',
          canEdit: true,
          joinedAt: '2026-12-01T08:00:00.000Z',
        },
        {
          userId: ben.id,
          name: 'Ben Beispiel',
          email: 'ben@example.org',
          role: 'member',
          canEdit: false,
          joinedAt: '2026-12-01T08:01:00.000Z',
        },
      ]);
    });

    it('hides the e-mail addresses from members who are not admins', async () => {
      const response = await get(`/api/households/${shared}/members`, benSession);
      expect(response.status).toBe(200);
      expect((response.body as { email: unknown }[]).map((member) => member.email)).toEqual([
        null,
        null,
      ]);
    });

    it('answers 404 for another household and 401 without a session', async () => {
      const foreign = await get(`/api/households/${shared}/members`, carlaSession);
      expect(foreign.status).toBe(404);
      expect(foreign.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
      expect((await get(`/api/households/${shared}/members`)).status).toBe(401);
    });
  });
});
