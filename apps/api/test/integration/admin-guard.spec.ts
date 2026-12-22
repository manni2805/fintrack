import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import { Controller, Get, Header, HttpCode, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AdminOnly } from '../../src/admin/admin-only.decorator.js';
import { Public } from '../../src/auth/session/public.decorator.js';
import { controllerRoutes } from './routes.js';
import {
  type BrowserSession,
  SAME_ORIGIN,
  type SeededUser,
  cookieHeader,
  createTestApp,
  createTestDatabase,
  makeAdministrator,
  seedUser,
  signIn,
  testConfig,
  withSession,
} from './support.js';

@AdminOnly()
@Controller('admin/test')
class AdminTestController {
  @Get()
  read(): string {
    return 'reached';
  }

  @Post(':userId')
  @HttpCode(200)
  change(): string {
    return 'changed';
  }

  @Public()
  @Get('public')
  opened(): string {
    return 'should never be reached';
  }
}

/** What somebody could forget below `/api/admin`. */
@Controller('admin/forgotten')
class ForgottenAdminController {
  @Get('guard')
  withoutGuard(): string {
    return 'reached';
  }

  @AdminOnly()
  @Get('header')
  @Header('Cache-Control', 'private, max-age=60')
  cached(): string {
    return 'reached';
  }
}

describe('the guard of the administration (ADR 0030)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let admin: SeededUser;
  let user: SeededUser;
  let adminSession: BrowserSession;
  let userSession: BrowserSession;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [
      AdminTestController,
      ForgottenAdminController,
    ]);
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    admin = await seedUser(app, { email: 'admin@example.org' });
    user = await seedUser(app, { email: 'user@example.org' });
    adminSession = await signIn(server, admin);
    userSession = await signIn(server, user);
  });

  beforeEach(() => makeAdministrator(dataSource, admin.id));

  afterAll(async () => {
    await app.close();
  });

  const get = (session: BrowserSession, path = '/api/admin/test') =>
    request(server).get(path).set('Cookie', cookieHeader(session.token));

  it('lets the administrator in, and the browser keeps nothing', async () => {
    const response = await get(adminSession);
    expect(response.status).toBe(200);
    expect(response.text).toBe('reached');
    expect(response.headers['cache-control']).toBe('no-store');
    const change = await request(server)
      .post(`/api/admin/test/${randomUUID()}`)
      .set(withSession(adminSession));
    expect(change.status).toBe(200);
  });

  it('answers 403 FORBIDDEN to everybody else', async () => {
    const response = await get(userSession);
    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: ErrorCode.FORBIDDEN });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it.each(['/api/admin/test', '/api/admin/test/public'])(
    'answers 401 without a session: %s',
    async (path) => {
      const response = await request(server).get(path);
      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
    },
  );

  it('checks the CSRF token first', async () => {
    const response = await request(server)
      .post(`/api/admin/test/${randomUUID()}`)
      .set({ ...SAME_ORIGIN, Cookie: cookieHeader(adminSession.token) });
    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
  });

  it('reads the role on every request: both sessions go on after it moved', async () => {
    await makeAdministrator(dataSource, user.id);
    expect((await get(adminSession)).status).toBe(403);
    expect((await get(userSession)).status).toBe(200);
  });

  it('is missed by the walk through all routes if it is forgotten', () => {
    const unprotected = controllerRoutes(app).filter(({ isOpenAdminRoute }) => isOpenAdminRoute);
    expect(unprotected.map(({ name }) => name).sort()).toEqual([
      'GET /api/admin/forgotten/guard',
      'GET /api/admin/forgotten/header',
    ]);
  });
});
