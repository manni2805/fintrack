import { Controller, Get } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Route, controllerRoutes, expressRoutes } from './routes.js';
import { createTestApp, createTestDatabase, testConfig } from './support.js';

/**
 * Routes for every signed-in user. They belong to the user, not to a household, and their services
 * take the user from the session. Think before you add one: a route that reads or writes data of a
 * household needs `@HouseholdAction()` or `@RecordAction()` (ADR 0011).
 */
const USER_LEVEL_ROUTES: readonly string[] = [
  'POST /api/auth/account/deletion',
  'POST /api/auth/logout',
  'GET /api/auth/me',
  'PUT /api/auth/password',
  'GET /api/exemption-allowances',
  'GET /api/households',
  'POST /api/households',
  'POST /api/invitations/accept',
  'PATCH /api/me',
  'GET /api/me/mfa',
  'POST /api/me/mfa/enrolment',
  'POST /api/me/mfa/enrolment/confirm',
  'POST /api/me/mfa/recovery-codes',
  'POST /api/me/mfa/replacement',
  'POST /api/me/mfa/replacement/confirm',
  'POST /api/me/mfa/turn-off',
  'GET /api/me/preferences',
  'PATCH /api/me/preferences',
  'GET /api/me/sessions',
  'DELETE /api/me/sessions',
  'DELETE /api/me/sessions/:publicId',
  'GET /api/notifications',
  'POST /api/notifications/read-all',
  'PATCH /api/notifications/:notificationId',
  'POST /api/notifications/test',
  'POST /api/push/subscription',
  'DELETE /api/push/subscription',
];

/** A route somebody forgot to protect, with a parameter that the guards do not know. */
@Controller('test/forgotten')
class ForgottenController {
  @Get(':goalId')
  read(): string {
    return 'reached';
  }
}
const FORGOTTEN = 'GET /api/test/forgotten/:goalId';

const isUserLevel = (route: Route) => USER_LEVEL_ROUTES.includes(route.name);

describe('access of every route (ADR 0011)', () => {
  let app: NestExpressApplication;
  let routes: Route[];

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [ForgottenController]);
    routes = controllerRoutes(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('knows every route that Express answers', () => {
    expect(routes.length).toBeGreaterThan(40);
    expect(routes.map((route) => route.name).sort()).toEqual(expressRoutes(app).sort());
  });

  it('finds exactly one rule for each route: public, household, record, administrator or user level', () => {
    const withoutOneRule = routes.filter(
      (route) =>
        [
          route.isPublic,
          route.hasHouseholdAction,
          route.hasRecordAction,
          route.isAdminOnly,
          isUserLevel(route),
        ].filter(Boolean).length !== 1,
    );
    expect(withoutOneRule.map((route) => route.name)).toEqual([FORGOTTEN]);
  });

  it('has the parameter that each guard needs', () => {
    for (const { name, hasHouseholdAction, hasRecordAction } of routes) {
      expect([name, /\/:hid(\/|$)/.test(name)]).toEqual([name, hasHouseholdAction]);
      if (hasRecordAction) expect(name).toMatch(/\/:id(\/|$)/);
    }
  });

  // `admin-guard.spec.ts` proves that this finds a route somebody forgot.
  it('has the guard of the administrator and no-store on every route below /api/admin', () => {
    expect(routes.filter((route) => route.isOpenAdminRoute).map(({ name }) => name)).toEqual([]);
  });

  it('lists no user-level route that does not exist', () => {
    const names = routes.map((route) => route.name);
    expect(USER_LEVEL_ROUTES.filter((name) => !names.includes(name))).toEqual([]);
  });
});
