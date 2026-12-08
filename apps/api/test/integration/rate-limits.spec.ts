import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SecurityCleanup } from '../../src/auth/session/security-cleanup.js';
import type { DatabaseConfig } from '../../src/config/app-config.js';
import {
  type BrowserSession,
  type SeededUser,
  TestClock,
  cookieHeader,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedUser,
  sessionCookieOf,
  testConfig,
  withSession,
} from './support.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const WRONG = 'certainly not the password';

const RATE_LIMITED_BODY = {
  type: 'about:blank',
  title: 'Too Many Requests',
  status: 429,
  code: ErrorCode.RATE_LIMITED,
  params: {},
};

let ipCounter = 0;
const clientIp = () => `198.18.${Math.floor(++ipCounter / 250)}.${(ipCounter % 250) + 1}`;

describe('rate limits of sign-in, pre-sessions and setup (ADR 0012, ADR 0020)', () => {
  let database: DatabaseConfig;
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let erika: SeededUser;
  // Starts on a full hour, so that every window starts with the test.
  const clock = new TestClock(new Date('2026-12-08T09:00:00.000Z'));

  beforeAll(async () => {
    database = await createTestDatabase();
    app = await createTestApp(testConfig(database), [], { clock });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    erika = await seedUser(app, { email: 'erika@example.org' });
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    // Every test starts in fresh windows, on the next full hour.
    const now = clock.now().getTime();
    clock.advance(Math.ceil((now + 1) / HOUR) * HOUR - now);
  });

  const post = (pre: BrowserSession, body: object, ip: string) =>
    request(server).post('/api/auth/login').set(withSession(pre, ip)).send(body);

  /** One sign-in attempt from its own pre-session and address. */
  const attempt = async (email: string, password: string, ip = clientIp()) =>
    post(await fetchCsrf(server, { ip }), { email, password }, ip);

  describe('sign-in per client address', () => {
    it('allows 20 attempts per 15 minutes from one address, whatever the account', async () => {
      const ip = clientIp();
      const pre = await fetchCsrf(server, { ip });
      for (let index = 0; index < 20; index++) {
        const response = await post(
          pre,
          { email: `nobody${index}@example.org`, password: WRONG },
          ip,
        );
        expect(response.status).toBe(401);
      }
      clock.advance(5 * MINUTE);
      const blocked = await post(pre, { email: erika.email, password: erika.password }, ip);
      expect(blocked.status).toBe(429);
      expect(blocked.body).toEqual(RATE_LIMITED_BODY);
      expect(blocked.headers['retry-after']).toBe(String(10 * 60));
      expect(sessionCookieOf(blocked)).toBeUndefined();

      // Another address is not affected, and the account was not counted while blocked.
      expect((await attempt(erika.email, erika.password)).status).toBe(204);

      clock.advance(10 * MINUTE);
      expect((await post(pre, { email: erika.email, password: erika.password }, ip)).status).toBe(
        204,
      );
    });
  });

  describe('sign-in per account', () => {
    it('slows down after 5 attempts per minute, from any address, even with the right password', async () => {
      for (let index = 0; index < 5; index++) {
        expect((await attempt(erika.email, WRONG)).status).toBe(401);
      }
      clock.advance(20 * 1000);
      const blocked = await attempt(erika.email, erika.password);
      expect(blocked.status).toBe(429);
      expect(blocked.body).toEqual(RATE_LIMITED_BODY);
      expect(blocked.headers['retry-after']).toBe('40');

      clock.advance(40 * 1000);
      expect((await attempt(erika.email, erika.password)).status).toBe(204);
    });

    it('counts every spelling of an address as the same account', async () => {
      const spellings = ['ERIKA@example.org', ' erika@EXAMPLE.org', 'Erika@Example.Org'];
      for (const email of [...spellings, erika.email, 'erika@example.ORG']) {
        expect((await attempt(email, WRONG)).status).toBe(401);
      }
      expect((await attempt(erika.email, erika.password)).status).toBe(429);
    });

    it('answers an unknown address exactly like a known one', async () => {
      const responses = [];
      for (let index = 0; index < 6; index++) {
        responses.push(await attempt('nobody@example.org', WRONG));
      }
      expect(responses.map((response) => response.status)).toEqual([401, 401, 401, 401, 401, 429]);
      expect(responses[5]!.body).toEqual(RATE_LIMITED_BODY);
    });

    it('waits longer as the attempts go on: 10 per 15 minutes, 20 per hour', async () => {
      const wrongMinute = async () => {
        for (let index = 0; index < 5; index++) {
          expect((await attempt(erika.email, WRONG)).status).toBe(401);
        }
        clock.advance(MINUTE);
      };
      // 10:00 and 10:01: five wrong attempts each, under the limit of a minute.
      await wrongMinute();
      await wrongMinute();
      let blocked = await attempt(erika.email, erika.password);
      expect(blocked.status).toBe(429);
      expect(blocked.headers['retry-after']).toBe(String(13 * 60));

      // 10:15: a new quarter, but the hour has counted 11 attempts so far.
      clock.advance(13 * MINUTE);
      await wrongMinute();
      for (let index = 0; index < 4; index++) {
        expect((await attempt(erika.email, WRONG)).status).toBe(401);
      }
      blocked = await attempt(erika.email, erika.password);
      expect(blocked.status).toBe(429);
      expect(blocked.headers['retry-after']).toBe(String(44 * 60));

      clock.advance(44 * MINUTE);
      expect((await attempt(erika.email, erika.password)).status).toBe(204);
    });

    it('starts over after a successful sign-in', async () => {
      for (let index = 0; index < 4; index++) {
        expect((await attempt(erika.email, WRONG)).status).toBe(401);
      }
      expect((await attempt(erika.email, erika.password)).status).toBe(204);
      for (let index = 0; index < 4; index++) {
        expect((await attempt(erika.email, WRONG)).status).toBe(401);
      }
      expect((await attempt(erika.email, erika.password)).status).toBe(204);
    });

    it('does not count requests the CSRF check rejects', async () => {
      const pre = await fetchCsrf(server, { ip: clientIp() });
      for (let index = 0; index < 6; index++) {
        const response = await request(server)
          .post('/api/auth/login')
          .set({ ...withSession(pre), 'X-CSRF-Token': '' })
          .send({ email: erika.email, password: WRONG });
        expect(response.status).toBe(403);
      }
      expect((await attempt(erika.email, erika.password)).status).toBe(204);
    });
  });

  describe('pre-sessions per client address', () => {
    it('allows 30 new pre-sessions per 15 minutes; an existing session still reads its token', async () => {
      const ip = clientIp();
      const sessions: BrowserSession[] = [];
      for (let index = 0; index < 30; index++) sessions.push(await fetchCsrf(server, { ip }));
      const blocked = await request(server).get('/api/auth/csrf').set('X-Forwarded-For', ip);
      expect(blocked.status).toBe(429);
      expect(blocked.body).toEqual(RATE_LIMITED_BODY);
      expect(blocked.headers['retry-after']).toBe(String(15 * 60));
      expect(sessionCookieOf(blocked)).toBeUndefined();

      const existing = await request(server)
        .get('/api/auth/csrf')
        .set({ Cookie: cookieHeader(sessions[0]!.token), 'X-Forwarded-For': ip });
      expect(existing.status).toBe(200);
      expect((await fetchCsrf(server, { ip: clientIp() })).csrfToken).toBeDefined();
    });
  });

  describe('counters', () => {
    it('stores only hashes of the keys, never an address or an e-mail address', async () => {
      const ip = clientIp();
      await attempt('counter@example.org', WRONG, ip);
      const rows: { key_hash: Buffer; hits: number }[] = await dataSource.query(
        'SELECT key_hash, hits FROM rate_limit_counter',
      );
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) expect(row.key_hash).toHaveLength(32);
      const dump = JSON.stringify(
        await dataSource.query("SELECT encode(key_hash, 'escape') AS key FROM rate_limit_counter"),
      );
      expect(dump).not.toContain(ip);
      expect(dump).not.toContain('counter@example.org');
    });

    it('keeps the counters in PostgreSQL, so a restart does not reset them', async () => {
      for (let index = 0; index < 5; index++) {
        expect((await attempt(erika.email, WRONG)).status).toBe(401);
      }
      const restarted = await createTestApp(testConfig(database), [], { clock });
      try {
        const restartedServer = restarted.getHttpServer() as App;
        const ip = clientIp();
        const pre = await fetchCsrf(restartedServer, { ip });
        const response = await request(restartedServer)
          .post('/api/auth/login')
          .set(withSession(pre, ip))
          .send({ email: erika.email, password: erika.password });
        expect(response.status).toBe(429);
      } finally {
        await restarted.close();
      }
    });

    it('deletes windows older than the longest limit in the periodic clean-up', async () => {
      await attempt('old@example.org', WRONG);
      const before: { count: number }[] = await dataSource.query(
        'SELECT count(*)::int AS count FROM rate_limit_counter',
      );
      expect(before[0]!.count).toBeGreaterThan(0);
      clock.advance(HOUR + MINUTE);
      await attempt('new@example.org', WRONG);
      await app.get(SecurityCleanup).run();
      const windows: { window_start: Date }[] = await dataSource.query(
        'SELECT window_start FROM rate_limit_counter',
      );
      expect(windows.length).toBeGreaterThan(0);
      for (const { window_start } of windows) {
        expect(window_start.getTime()).toBeGreaterThan(clock.now().getTime() - HOUR);
      }
    });
  });
});

describe('rate limit of the instance setup', () => {
  it('allows 10 setup attempts per 15 minutes from one address', async () => {
    const clock = new TestClock(new Date('2026-12-08T09:00:00.000Z'));
    const app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    try {
      const server = app.getHttpServer() as App;
      const ip = clientIp();
      const pre = await fetchCsrf(server, { ip });
      const body = {
        name: 'Erika Musterfrau',
        email: 'erika@example.org',
        password: 'PasswordPassword',
        language: 'de',
      };
      for (let index = 0; index < 10; index++) {
        const response = await request(server)
          .post('/api/setup')
          .set(withSession(pre, ip))
          .send(body);
        expect(response.status).toBe(400);
      }
      const blocked = await request(server)
        .post('/api/setup')
        .set(withSession(pre, ip))
        .send({ ...body, password: 'ein langer Satz als Passwort' });
      expect(blocked.status).toBe(429);
      expect(blocked.body).toEqual(RATE_LIMITED_BODY);
      expect(blocked.headers['retry-after']).toBe(String(15 * 60));

      const other = clientIp();
      const response = await request(server)
        .post('/api/setup')
        .set(withSession(await fetchCsrf(server, { ip: other }), other))
        .send({ ...body, password: 'ein langer Satz als Passwort' });
      expect(response.status).toBe(204);
    } finally {
      await app.close();
    }
  });
});
