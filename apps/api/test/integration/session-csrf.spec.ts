import { createHash } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Public } from '../../src/auth/session/public.decorator.js';
import { SecurityCleanup } from '../../src/auth/session/security-cleanup.js';
import {
  TestClock,
  cookieHeader,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  sessionCookieOf,
  testConfig,
  withSession,
} from './support.js';

const HOUR = 60 * 60 * 1000;
const sha256 = (value: string) => createHash('sha256').update(value).digest();

@Controller('test-session')
class SessionTestController {
  @Public()
  @Post('public')
  @HttpCode(204)
  publicChange(): void {
    // Changes nothing; stands for sign-in, setup and other public state-changing routes.
  }

  @Get('protected')
  protectedRead(): { ok: true } {
    return { ok: true };
  }
}

let ipCounter = 0;
const clientIp = () => `198.51.100.${++ipCounter}`;

describe('sessions and CSRF (ADR 0012)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  const clock = new TestClock(new Date('2026-12-08T10:00:00.000Z'));

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [SessionTestController], {
      clock,
    });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  const sessionRow = async (token: string) => {
    const rows: Record<string, unknown>[] = await dataSource.query(
      `SELECT user_id, csrf_token_hash, created_at, idle_expires_at, absolute_expires_at
         FROM user_session WHERE token_hash = $1`,
      [sha256(token)],
    );
    return rows[0];
  };

  describe('GET /api/auth/csrf', () => {
    it('creates an anonymous pre-session and sets the session cookie', async () => {
      const response = await request(server)
        .get('/api/auth/csrf')
        .set('X-Forwarded-For', clientIp());
      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      const token = sessionCookieOf(response);
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      const csrfToken = (response.body as { csrfToken: string }).csrfToken;
      expect(Object.keys(response.body as object)).toEqual(['csrfToken']);
      expect(csrfToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(csrfToken).not.toBe(token);

      const row = await sessionRow(token!);
      expect(row).toMatchObject({
        user_id: null,
        created_at: clock.now(),
        idle_expires_at: new Date(clock.now().getTime() + 2 * HOUR),
        absolute_expires_at: new Date(clock.now().getTime() + 2 * HOUR),
      });
      expect(row?.['csrf_token_hash']).toEqual(sha256(csrfToken));
    });

    it('sets the cookie with __Host- prefix, HttpOnly, Secure, SameSite=Lax and Path=/', async () => {
      const response = await request(server)
        .get('/api/auth/csrf')
        .set('X-Forwarded-For', clientIp());
      const cookie = (response.headers['set-cookie'] as unknown as string[])[0]!;
      const attributes = cookie.split('; ').slice(1);
      expect(cookie.startsWith('__Host-fintrack_session=')).toBe(true);
      expect(attributes).toEqual(
        expect.arrayContaining(['Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax']),
      );
      expect(attributes.some((attribute) => attribute.startsWith('Domain'))).toBe(false);
      const expires = attributes.find((attribute) => attribute.startsWith('Expires='));
      expect(new Date(expires!.slice('Expires='.length)).getTime()).toBe(
        Math.floor((clock.now().getTime() + 2 * HOUR) / 1000) * 1000,
      );
    });

    it('returns the same token for an existing session and creates no second row', async () => {
      const first = await fetchCsrf(server, { ip: clientIp() });
      const response = await request(server)
        .get('/api/auth/csrf')
        .set('Cookie', cookieHeader(first.token));
      expect(response.status).toBe(200);
      expect(sessionCookieOf(response)).toBeUndefined();
      expect((response.body as { csrfToken: string }).csrfToken).toBe(first.csrfToken);
    });

    it('never adopts a token chosen by the client', async () => {
      const chosen = 'C'.repeat(43);
      const session = await fetchCsrf(server, { token: chosen, ip: clientIp() });
      expect(session.token).not.toBe(chosen);
      expect(await sessionRow(chosen)).toBeUndefined();
    });

    it('replaces a pre-session after 2 hours and deletes the expired row', async () => {
      const first = await fetchCsrf(server, { ip: clientIp() });
      clock.advance(2 * HOUR);
      const second = await fetchCsrf(server, { token: first.token, ip: clientIp() });
      expect(second.token).not.toBe(first.token);
      expect(second.csrfToken).not.toBe(first.csrfToken);
      expect(await sessionRow(first.token)).toBeUndefined();
    });
  });

  describe('CSRF check of state-changing requests', () => {
    it('lets a request with the token of its session pass', async () => {
      const session = await fetchCsrf(server, { ip: clientIp() });
      const response = await request(server)
        .post('/api/test-session/public')
        .set(withSession(session));
      expect(response.status).toBe(204);
    });

    it.each([
      ['without X-CSRF-Token', (headers: Record<string, string>) => delete headers['X-CSRF-Token']],
      [
        'with a wrong X-CSRF-Token',
        (headers: Record<string, string>) => (headers['X-CSRF-Token'] = 'W'.repeat(43)),
      ],
      [
        'with an empty X-CSRF-Token',
        (headers: Record<string, string>) => (headers['X-CSRF-Token'] = ''),
      ],
      ['without a session cookie', (headers: Record<string, string>) => delete headers['Cookie']],
      [
        'from another origin, even with the right token',
        (headers: Record<string, string>) => (headers['Origin'] = 'https://evil.example'),
      ],
      [
        'with Sec-Fetch-Site cross-site, even with the right token',
        (headers: Record<string, string>) => (headers['Sec-Fetch-Site'] = 'cross-site'),
      ],
    ])('rejects a request %s with 403 CSRF_INVALID', async (_name, change) => {
      const session = await fetchCsrf(server, { ip: clientIp() });
      const headers = withSession(session);
      change(headers);
      const response = await request(server).post('/api/test-session/public').set(headers);
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
    });

    it('rejects the token of another session', async () => {
      const mine = await fetchCsrf(server, { ip: clientIp() });
      const other = await fetchCsrf(server, { ip: clientIp() });
      const response = await request(server)
        .post('/api/test-session/public')
        .set(withSession({ token: mine.token, csrfToken: other.csrfToken }));
      expect(response.status).toBe(403);
    });

    it('rejects the token of an expired pre-session', async () => {
      const session = await fetchCsrf(server, { ip: clientIp() });
      clock.advance(2 * HOUR);
      const response = await request(server)
        .post('/api/test-session/public')
        .set(withSession(session));
      expect(response.status).toBe(403);
    });

    it('lets GET pass without a token', async () => {
      const response = await request(server)
        .get('/api/health')
        .set({ Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' });
      expect(response.status).toBe(200);
    });
  });

  describe('session guard', () => {
    it('answers 401 UNAUTHENTICATED without a session', async () => {
      const response = await request(server).get('/api/test-session/protected');
      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
    });

    it('answers 401 for an anonymous pre-session', async () => {
      const session = await fetchCsrf(server, { ip: clientIp() });
      const response = await request(server)
        .get('/api/test-session/protected')
        .set('Cookie', cookieHeader(session.token));
      expect(response.status).toBe(401);
    });
  });

  it('deletes expired sessions in the periodic clean-up, and only those', async () => {
    const expiring = await fetchCsrf(server, { ip: clientIp() });
    clock.advance(HOUR);
    const fresh = await fetchCsrf(server, { ip: clientIp() });
    clock.advance(HOUR);
    await app.get(SecurityCleanup).run();
    expect(await sessionRow(expiring.token)).toBeUndefined();
    expect(await sessionRow(fresh.token)).toBeDefined();
  });

  it('keeps GET /api/health away from the database, even with a session cookie', async () => {
    const session = await fetchCsrf(server, { ip: clientIp() });
    await app.get(DataSource).destroy();
    const response = await request(server)
      .get('/api/health')
      .set('Cookie', cookieHeader(session.token));
    expect(response.status).toBe(200);
  });
});
