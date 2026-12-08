import { ErrorCode, PROBLEM_CONTENT_TYPE } from '@fintrack/shared';
import { Body, Controller, Delete, Get, HttpCode, Patch, Post, Put } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { IsString, MaxLength } from 'class-validator';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GLOBAL_RATE_LIMIT } from '../../src/http/rate-limit.js';
import { Public } from '../../src/auth/session/public.decorator.js';
import {
  captureLogs,
  cookieHeader,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  testConfig,
  withSession,
} from './support.js';

const APP_ORIGIN = 'https://fintrack.test';

class EchoDto {
  @IsString()
  @MaxLength(20)
  name!: string;
}

/** Routes for the tests only; the API has no state-changing endpoint yet. */
/** Public, so the tests need no signed-in user; state-changing routes still need a CSRF token. */
@Public()
@Controller('test')
class TestController {
  constructor(private readonly dataSource: DataSource) {}

  /** A PostgreSQL error whose message contains a value of the request (SQLSTATE 22P02). */
  @Get('db-error')
  async dbError(): Promise<never> {
    await this.dataSource.query('SELECT $1::uuid', ['not-a-uuid-request-value']);
    throw new Error('unreachable');
  }

  @Post('echo')
  create(@Body() dto: EchoDto): EchoDto {
    return { name: dto.name };
  }

  @Put('echo')
  replace(@Body() dto: EchoDto): EchoDto {
    return { name: dto.name };
  }

  @Patch('echo')
  update(@Body() dto: EchoDto): EchoDto {
    return { name: dto.name };
  }

  @Delete('echo')
  @HttpCode(204)
  remove(): void {
    // Nothing to delete.
  }

  @Get('ping')
  ping(): { pong: true } {
    return { pong: true };
  }

  @Get('boom')
  boom(): never {
    throw new Error('internal detail: connection to /srv/db refused');
  }
}

/** Headers of a same-origin request of the web app with its pre-session (set in beforeAll). */
let sameOrigin: Record<string, string>;
let sessionToken: string;

let ipCounter = 0;
/** A client address of its own, so the rate limit of one test does not affect another. */
const clientIp = () => `203.0.113.${++ipCounter}`;

describe('HTTP foundation', () => {
  let app: NestExpressApplication;
  let server: App;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [TestController]);
    server = app.getHttpServer() as App;
    const session = await fetchCsrf(server);
    sameOrigin = withSession(session);
    sessionToken = session.token;
  });

  afterAll(async () => {
    await app.close();
  });

  const expectProblem = (response: request.Response, status: number, code: ErrorCode) => {
    expect(response.status).toBe(status);
    expect(String(response.headers['content-type']).split(';')[0]).toBe(PROBLEM_CONTENT_TYPE);
    expect(response.body).toMatchObject({ type: 'about:blank', status, code });
    // Field errors only for VALIDATION_FAILED; never a message, stack or other detail.
    const keys = ['code', 'params', 'status', 'title', 'type'];
    if (code === ErrorCode.VALIDATION_FAILED) keys.push('errors');
    expect(Object.keys(response.body as object).sort()).toEqual(keys.sort());
  };

  describe('GET /api/health', () => {
    it('answers only the minimal body, without version or dependency details', async () => {
      const response = await request(server).get('/api/health');
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ status: 'ok' });
      expect(response.headers['x-powered-by']).toBeUndefined();
      expect(response.headers['server']).toBeUndefined();
    });
  });

  describe('problem+json errors', () => {
    it('answers an unknown route with NOT_FOUND', async () => {
      const response = await request(server).get('/api/does-not-exist');
      expectProblem(response, 404, ErrorCode.NOT_FOUND);
      expect(response.body).toEqual({
        type: 'about:blank',
        title: 'Not Found',
        status: 404,
        code: ErrorCode.NOT_FOUND,
        params: {},
      });
    });

    it('answers a validation error with VALIDATION_FAILED and one error code per field', async () => {
      const response = await request(server)
        .post('/api/test/echo')
        .set(sameOrigin)
        .send({ name: 42, admin: 'smuggled-value' });
      expectProblem(response, 400, ErrorCode.VALIDATION_FAILED);
      expect(response.body.params).toEqual({});
      expect(response.body.errors).toEqual({
        admin: { code: 'UNKNOWN_FIELD', params: {} },
        name: { code: 'IS_STRING', params: {} },
      });
      expect(response.text).not.toContain('smuggled-value');
    });

    it('answers malformed JSON with BAD_REQUEST and no parser details', async () => {
      const response = await request(server)
        .post('/api/test/echo')
        .set(sameOrigin)
        .set('Content-Type', 'application/json')
        .send('{"name": ');
      expectProblem(response, 400, ErrorCode.BAD_REQUEST);
      expect(response.text).not.toMatch(/JSON|position|Unexpected/i);
    });

    it('answers an unexpected error with INTERNAL_ERROR and no stack or message', async () => {
      const response = await request(server).get('/api/test/boom');
      expectProblem(response, 500, ErrorCode.INTERNAL_ERROR);
      expect(response.text).not.toContain('internal detail');
      expect(response.text).not.toContain('/srv/db');
      expect(response.text).not.toMatch(/\bat \S+ \(/);
    });
  });

  describe('cross-site request guard', () => {
    it('lets a same-origin POST pass', async () => {
      const response = await request(server)
        .post('/api/test/echo')
        .set(sameOrigin)
        .send({ name: 'Urlaub' });
      expect(response.status).toBe(201);
      expect(response.body).toEqual({ name: 'Urlaub' });
    });

    it('rejects a POST with Sec-Fetch-Site cross-site', async () => {
      const response = await request(server)
        .post('/api/test/echo')
        .set({ Origin: APP_ORIGIN, 'Sec-Fetch-Site': 'cross-site' })
        .send({ name: 'Urlaub' });
      expectProblem(response, 403, ErrorCode.CSRF_INVALID);
    });

    it.each([
      ['another origin', { Origin: 'https://evil.example' }],
      [
        'a sibling subdomain',
        { Origin: 'https://evil.fintrack.test', 'Sec-Fetch-Site': 'same-site' },
      ],
      ['another scheme', { Origin: 'http://fintrack.test' }],
      ['another port', { Origin: 'https://fintrack.test:8443' }],
      ['an opaque origin', { Origin: 'null' }],
    ])('rejects a POST from %s', async (_name, headers) => {
      const response = await request(server)
        .post('/api/test/echo')
        .set(headers)
        .send({ name: 'Urlaub' });
      expectProblem(response, 403, ErrorCode.CSRF_INVALID);
    });

    it.each(['put', 'patch', 'delete'] as const)('rejects a cross-site %s', async (method) => {
      const agent = request(server);
      const response = await agent[method]('/api/test/echo')
        .set({ Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' })
        .send({ name: 'Urlaub' });
      expectProblem(response, 403, ErrorCode.CSRF_INVALID);
    });

    it('rejects before validating the body', async () => {
      const response = await request(server)
        .post('/api/test/echo')
        .set({ 'Sec-Fetch-Site': 'cross-site' })
        .send({ unknown: true });
      expectProblem(response, 403, ErrorCode.CSRF_INVALID);
    });

    it('lets a cross-site GET pass, as safe methods change nothing', async () => {
      const response = await request(server)
        .get('/api/health')
        .set({ Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' });
      expect(response.status).toBe(200);
    });

    it.each([
      ['without Origin and Sec-Fetch-Site', {}],
      ['without Origin', { 'Sec-Fetch-Site': 'same-origin' }],
      [
        'from the app origin with Sec-Fetch-Site same-site',
        { Origin: APP_ORIGIN, 'Sec-Fetch-Site': 'same-site' },
      ],
      [
        'from the app origin with Sec-Fetch-Site none',
        { Origin: APP_ORIGIN, 'Sec-Fetch-Site': 'none' },
      ],
    ])('rejects a POST %s', async (_name, headers) => {
      const response = await request(server)
        .post('/api/test/echo')
        .set(headers)
        .send({ name: 'Urlaub' });
      expectProblem(response, 403, ErrorCode.CSRF_INVALID);
    });
  });

  describe('security headers', () => {
    it.each([
      ['a success', '/api/health'],
      ['an error', '/api/does-not-exist'],
    ])('are set on %s response', async (_name, path) => {
      const response = await request(server).get(path);
      expect(response.headers).toMatchObject({
        'content-security-policy':
          "default-src 'none';base-uri 'none';form-action 'none';frame-ancestors 'none'",
        'strict-transport-security': 'max-age=31536000; includeSubDomains',
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
        'referrer-policy': 'no-referrer',
        'cross-origin-opener-policy': 'same-origin',
        'cross-origin-resource-policy': 'same-origin',
      });
      expect(response.headers['x-powered-by']).toBeUndefined();
    });

    it.each([
      ['the health check', '/api/health', 'no-store'],
      ['any other API response', '/api/test/ping', 'private, no-cache'],
      ['an error', '/api/does-not-exist', 'private, no-cache'],
    ])('let %s be cached as ADRs 0013 and 0015 say', async (_name, path, cacheControl) => {
      const response = await request(server).get(path);
      expect(response.headers['cache-control']).toBe(cacheControl);
    });
  });

  describe('rate limit', () => {
    it('answers RATE_LIMITED with Retry-After once a client exceeds the global limit', async () => {
      const ip = clientIp();
      for (let i = 0; i < GLOBAL_RATE_LIMIT.limit; i++) {
        const response = await request(server).get('/api/test/ping').set('X-Forwarded-For', ip);
        expect(response.status).toBe(200);
      }
      const limited = await request(server).get('/api/test/ping').set('X-Forwarded-For', ip);
      expectProblem(limited, 429, ErrorCode.RATE_LIMITED);
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);

      const other = await request(server).get('/api/test/ping').set('X-Forwarded-For', clientIp());
      expect(other.status).toBe(200);
    });

    it('trusts exactly one proxy: a client cannot escape the limit with a forged X-Forwarded-For', async () => {
      const ip = clientIp();
      for (let i = 0; i < GLOBAL_RATE_LIMIT.limit; i++) {
        await request(server)
          .get('/api/test/ping')
          .set('X-Forwarded-For', `198.51.100.${i % 250}, ${ip}`);
      }
      const forged = await request(server)
        .get('/api/test/ping')
        .set('X-Forwarded-For', `192.0.2.77, ${ip}`);
      expect(forged.status).toBe(429);
    });
  });

  describe('logging', () => {
    it('logs an unexpected error with its name, SQLSTATE and stack frames, never its message', async () => {
      const logs = await captureLogs(async () => {
        await request(server).get('/api/test/db-error');
        await request(server).get('/api/test/boom');
      });
      const records = logs
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as { message?: string; params?: Record<string, unknown> });
      const errors = records.filter((record) => record.message === 'Unexpected error');
      expect(errors.map((record) => record.params?.['errorName'])).toEqual([
        'QueryFailedError',
        'Error',
      ]);
      expect(errors[0]?.params?.['sqlState']).toBe('22P02');
      expect(errors[1]?.params?.['sqlState']).toBeUndefined();
      for (const record of errors) {
        const stack = record.params?.['stack'];
        expect(Array.isArray(stack)).toBe(true);
        expect((stack as string[]).every((frame) => frame.startsWith('at '))).toBe(true);
      }
      expect(logs).not.toContain('not-a-uuid-request-value');
      expect(logs).not.toContain('invalid input syntax');
      expect(logs).not.toContain('internal detail');
      expect(logs).not.toContain('/srv/db');
    });

    it('writes one JSON line per request without cookies, authorization, bodies or query strings', async () => {
      const logs = await captureLogs(async () => {
        await request(server)
          .post('/api/test/echo')
          .set(sameOrigin)
          .set('Cookie', `__Host-session=cookie-secret-value; ${cookieHeader(sessionToken)}`)
          .set('Authorization', 'Bearer authorization-secret-value')
          .set('X-Forwarded-For', '203.0.113.250')
          .send({ name: 'body-secret' });
        await request(server)
          .get('/api/test/boom?token=query-secret-value')
          .set('Cookie', '__Host-session=cookie-secret-value')
          .set('Authorization', 'Bearer authorization-secret-value')
          .set('X-Forwarded-For', '203.0.113.251');
      });

      const lines = logs.trim().split('\n');
      const records = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
      expect(records).toContainEqual(
        expect.objectContaining({
          message: 'request',
          params: expect.objectContaining({ method: 'POST', route: '/api/test/echo', status: 201 }),
        }),
      );
      expect(records).toContainEqual(
        expect.objectContaining({
          level: 'error',
          message: 'Unexpected error',
          params: expect.objectContaining({ errorName: 'Error' }),
        }),
      );
      for (const secret of [
        'cookie-secret-value',
        'authorization-secret-value',
        'body-secret',
        'query-secret-value',
        '203.0.113',
      ]) {
        expect(logs).not.toContain(secret);
      }
    });
  });
});
