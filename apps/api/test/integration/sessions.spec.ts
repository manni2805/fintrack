import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type BrowserSession,
  SAME_ORIGIN,
  type SeededUser,
  TestClock,
  cookieHeader,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedUser,
  testConfig,
  withSession,
} from './support.js';

const FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0';
const SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
let ipCounter = 0;
const clientIp = () => `203.0.113.${++ipCounter}`;

describe('own sessions (S15, ADR 0012)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  const clock = new TestClock(new Date('2026-12-10T12:00:00.000Z'));

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  /** Signs in with a given User-Agent; returns the session with its CSRF token. */
  const signInWith = async (user: SeededUser, agent: string, ip = clientIp()) => {
    const pre = await fetchCsrf(server, { ip });
    const response = await request(server)
      .post('/api/auth/login')
      .set({ ...withSession(pre, ip), 'User-Agent': agent })
      .send({ email: user.email, password: user.password });
    expect(response.status).toBe(204);
    const token = /__Host-fintrack_session=([^;]+)/.exec(
      ([] as string[]).concat(response.headers['set-cookie'] ?? []).join(';'),
    )![1]!;
    return fetchCsrf(server, { token, ip });
  };

  const list = (session: BrowserSession) =>
    request(server).get('/api/me/sessions').set('Cookie', cookieHeader(session.token));

  const end = (session: BrowserSession, publicId: string, ip?: string) =>
    request(server).delete(`/api/me/sessions/${publicId}`).set(withSession(session, ip));

  const endOthers = (session: BrowserSession, ip?: string) =>
    request(server).delete('/api/me/sessions').set(withSession(session, ip));

  const me = (session: BrowserSession) =>
    request(server).get('/api/auth/me').set('Cookie', cookieHeader(session.token));

  const publicIdOf = async (session: BrowserSession): Promise<string> => {
    const response = await list(session);
    return (response.body as { publicId: string; current: boolean }[]).find(
      (entry) => entry.current,
    )!.publicId;
  };

  it('lists only the own signed-in sessions, the current one first, without internal ids', async () => {
    const user = await seedUser(app, { email: 'list@example.org' });
    const stranger = await seedUser(app, { email: 'list-stranger@example.org' });
    const firstSeen = clock.now();
    const phone = await signInWith(user, SAFARI);
    clock.advance(60_000);
    const desktop = await signInWith(user, FIREFOX);
    await signInWith(stranger, FIREFOX);
    await fetchCsrf(server, { ip: clientIp() }); // a pre-session is never listed
    clock.advance(60_000);
    expect((await me(phone)).status).toBe(200); // touches the phone session

    const response = await list(desktop);
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual([
      {
        publicId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        createdAt: new Date(firstSeen.getTime() + 60_000).toISOString(),
        // Touched by this request (a write at most once a minute).
        lastSeenAt: new Date(firstSeen.getTime() + 120_000).toISOString(),
        userAgent: FIREFOX,
        current: true,
      },
      {
        publicId: expect.stringMatching(/^[0-9a-f-]{36}$/),
        createdAt: firstSeen.toISOString(),
        lastSeenAt: new Date(firstSeen.getTime() + 120_000).toISOString(),
        userAgent: SAFARI,
        current: false,
      },
    ]);
    const rows = (await dataSource.query(
      'SELECT id, public_id FROM user_session WHERE user_id = $1',
      [user.id],
    )) as { id: string; public_id: string }[];
    const text = response.text;
    for (const row of rows) expect(text).not.toContain(row.id);
    expect(text).not.toContain(desktop.token);
    expect(new Set(rows.map((row) => row.public_id))).toEqual(
      new Set((response.body as { publicId: string }[]).map((entry) => entry.publicId)),
    );
  });

  it('ends one of the own sessions', async () => {
    const user = await seedUser(app, { email: 'end-one@example.org' });
    const phone = await signInWith(user, SAFARI);
    const ip = clientIp();
    const desktop = await signInWith(user, FIREFOX, ip);
    const phoneId = await publicIdOf(phone);

    const response = await end(desktop, phoneId, ip);
    expect(response.status).toBe(204);
    expect((await me(phone)).status).toBe(401);
    expect((await me(desktop)).status).toBe(200);
    expect((await list(desktop)).body).toHaveLength(1);

    const [event] = await dataSource.query(
      `SELECT actor_user_id, target_type, meta FROM audit_event WHERE action = 'auth.session.ended'`,
    );
    expect(event).toEqual({
      actor_user_id: user.id,
      target_type: 'user_session',
      meta: { ip, current: false },
    });
    // Ending it again: it no longer exists.
    expect((await end(desktop, phoneId)).status).toBe(404);
  });

  it('signs out when the current session is ended', async () => {
    const user = await seedUser(app, { email: 'end-current@example.org' });
    const session = await signInWith(user, FIREFOX);
    const response = await end(session, await publicIdOf(session));
    expect(response.status).toBe(204);
    expect(response.headers['set-cookie']?.[0]).toMatch(/^__Host-fintrack_session=;/);
    expect(response.headers['clear-site-data']).toBe('"cache"');
    expect((await me(session)).status).toBe(401);
  });

  it("answers 404 for another user's session and leaves it alone", async () => {
    const user = await seedUser(app, { email: 'not-mine@example.org' });
    const other = await seedUser(app, { email: 'not-mine-other@example.org' });
    const mine = await signInWith(user, FIREFOX);
    const theirs = await signInWith(other, SAFARI);
    const response = await end(mine, await publicIdOf(theirs));
    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      type: 'about:blank',
      title: 'Not Found',
      status: 404,
      code: ErrorCode.NOT_FOUND,
      params: {},
    });
    expect((await me(theirs)).status).toBe(200);
    // Unknown ids answer the same.
    const unknown = await end(mine, '00000000-0000-4000-8000-000000000000');
    expect(unknown.status).toBe(404);
    expect(unknown.text).toBe(response.text);
  });

  it('rejects an id that is not a UUID', async () => {
    const user = await seedUser(app, { email: 'bad-id@example.org' });
    const session = await signInWith(user, FIREFOX);
    const response = await end(session, 'not-a-uuid');
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      code: ErrorCode.VALIDATION_FAILED,
      errors: { publicId: { code: 'IS_UUID' } },
    });
  });

  it('ends every other session of the user and keeps the current one', async () => {
    const user = await seedUser(app, { email: 'end-others@example.org' });
    const other = await seedUser(app, { email: 'end-others-bystander@example.org' });
    const first = await signInWith(user, SAFARI);
    const second = await signInWith(user, SAFARI);
    const ip = clientIp();
    const current = await signInWith(user, FIREFOX, ip);
    const bystander = await signInWith(other, FIREFOX);

    const response = await endOthers(current, ip);
    expect(response.status).toBe(204);
    expect((await me(first)).status).toBe(401);
    expect((await me(second)).status).toBe(401);
    expect((await me(current)).status).toBe(200);
    expect((await me(bystander)).status).toBe(200);
    const [event] = await dataSource.query(
      `SELECT actor_user_id, target_type, target_id, meta FROM audit_event WHERE action = 'auth.session.endedOthers'`,
    );
    expect(event).toEqual({
      actor_user_id: user.id,
      target_type: null,
      target_id: null,
      meta: { ip, endedSessions: 2 },
    });
  });

  it('needs a signed-in session', async () => {
    const pre = await fetchCsrf(server, { ip: clientIp() });
    expect((await list(pre)).status).toBe(401);
    expect((await endOthers(pre)).status).toBe(401);
    expect((await end(pre, '00000000-0000-4000-8000-000000000000')).status).toBe(401);
  });

  it('needs the CSRF token to end sessions', async () => {
    const user = await seedUser(app, { email: 'sessions-csrf@example.org' });
    const session = await signInWith(user, FIREFOX);
    const other = await signInWith(user, SAFARI);
    const headers = { ...SAME_ORIGIN, Cookie: cookieHeader(session.token) };
    const one = await request(server)
      .delete(`/api/me/sessions/${await publicIdOf(other)}`)
      .set(headers);
    expect(one.status).toBe(403);
    expect(one.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
    const all = await request(server).delete('/api/me/sessions').set(headers);
    expect(all.status).toBe(403);
    expect((await me(other)).status).toBe(200);
  });

  it('allows ending sessions 30 times per 15 minutes per account', async () => {
    const user = await seedUser(app, { email: 'sessions-limit@example.org' });
    const session = await signInWith(user, FIREFOX);
    const statuses: number[] = [];
    for (let index = 0; index < 31; index++) {
      statuses.push((await endOthers(session, clientIp())).status);
    }
    expect(statuses.slice(0, 30)).toEqual(Array(30).fill(204));
    expect(statuses[30]).toBe(429);
    expect((await end(session, await publicIdOf(session))).status).toBe(429);
    clock.advance(15 * 60 * 1000);
  });
});
