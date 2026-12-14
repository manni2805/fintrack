import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Public } from '../../src/auth/session/public.decorator.js';
import {
  CurrentRecord,
  RecordAction,
  type RecordContext,
} from '../../src/households/access/record-access.js';
import {
  type BrowserSession,
  SAME_ORIGIN,
  type SeededUser,
  cookieHeader,
  createTestApp,
  createTestDatabase,
  seedAccount,
  seedHousehold,
  seedUser,
  signIn,
  testConfig,
  withSession,
} from './support.js';

/** Routes that only exercise the central guard of short paths (ADR 0011). */
@Controller('test/accounts')
class RecordGuardTestController {
  @Get('without-id')
  @RecordAction('account', 'accounts.read')
  withoutId(): string {
    return 'should never be reached';
  }

  @Get('undeclared/:id')
  undeclared(): string {
    return 'should never be reached';
  }

  @Get('public/:id')
  @Public()
  @RecordAction('account', 'accounts.read')
  open(): string {
    return 'should never be reached';
  }

  @Get(':id')
  @RecordAction('account', 'accounts.read')
  read(@CurrentRecord() record: RecordContext): RecordContext {
    return record;
  }

  @Post(':id')
  @HttpCode(200)
  @RecordAction('account', 'accounts.update')
  update(@CurrentRecord() record: RecordContext): { recordId: string } {
    return { recordId: record.recordId };
  }

  /** A route about two areas of the household. */
  @Get(':id/both')
  @RecordAction('account', 'accounts.update', 'goals.read')
  both(): { reached: boolean } {
    return { reached: true };
  }

  /** Someone takes the record on a route that checked nothing. */
  @Get()
  unchecked(@CurrentRecord() record: RecordContext): RecordContext {
    return record;
  }
}

describe('central guard of short paths (ADR 0011)', () => {
  let app: NestExpressApplication;
  let server: App;
  let admin: SeededUser;
  let viewer: SeededUser;
  let stranger: SeededUser;
  const session: Record<string, BrowserSession> = {};
  let shared: string;
  let ofViewer: string;
  let ofAdmin: string;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [RecordGuardTestController]);
    server = app.getHttpServer() as App;
    admin = await seedUser(app, { email: 'admin@example.org' });
    viewer = await seedUser(app, { email: 'viewer@example.org' });
    stranger = await seedUser(app, { email: 'stranger@example.org' });
    for (const user of [admin, viewer, stranger]) session[user.id] = await signIn(server, user);
    shared = await seedHousehold(app, {
      members: [{ userId: admin.id, role: 'admin' }, { userId: viewer.id }],
    });
    ofViewer = await seedAccount(app, shared, { ownerId: viewer.id });
    ofAdmin = await seedAccount(app, shared, { ownerId: admin.id });
  });

  afterAll(async () => {
    await app.close();
  });

  const get = (path: string, user: SeededUser) =>
    request(server)
      .get(`/api/test/accounts${path}`)
      .set('Cookie', cookieHeader(session[user.id]!.token));
  const post = (id: string, user: SeededUser) =>
    request(server).post(`/api/test/accounts/${id}`).set(withSession(session[user.id]!));

  it('hands the household, the membership and the ownership to the route', async () => {
    const response = await get(`/${ofViewer}`, viewer);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      record: 'account',
      recordId: ofViewer,
      householdId: shared,
      userId: viewer.id,
      ownsAccount: true,
      membership: {
        isPrivate: false,
        role: 'member',
        canEdit: false,
        shareGoals: true,
        shareRates: true,
        shareBalances: true,
        shareExemption: true,
      },
    });
    expect((await get(`/${ofViewer}`, admin)).body).toMatchObject({ ownsAccount: false });
  });

  it('asks the policy with the owner of the record', async () => {
    expect((await post(ofViewer, viewer)).status).toBe(200);
    const refused = await post(ofAdmin, viewer);
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({ code: ErrorCode.FORBIDDEN });
    expect((await post(ofViewer, admin)).status).toBe(200);
  });

  it('answers the same 404 for a missing record and one of another household', async () => {
    const answers = await Promise.all([
      get(`/${randomUUID()}`, stranger),
      get('/not-a-uuid', stranger),
      get(`/${ofAdmin}`, stranger),
      post(ofAdmin, stranger),
    ]);
    for (const response of answers) {
      expect(response.status).toBe(404);
      expect(response.body).toEqual(answers[0]!.body);
    }
    expect(answers[0]!.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
  });

  it('answers 404 to the owner while the balances are not shared', async () => {
    const hidden = await seedHousehold(app, {
      members: [{ userId: admin.id, role: 'admin' }, { userId: viewer.id }],
      sharing: { balances: false },
    });
    const id = await seedAccount(app, hidden, { ownerId: viewer.id });
    expect((await get(`/${id}`, viewer)).status).toBe(404);
    expect((await get(`/${id}`, admin)).status).toBe(200);
  });

  it('needs every action of a route, and hides the record if one of them is hidden', async () => {
    expect((await get(`/${ofViewer}/both`, viewer)).status).toBe(200);
    expect((await get(`/${ofAdmin}/both`, viewer)).status).toBe(403);
    const withoutGoals = await seedHousehold(app, {
      members: [{ userId: admin.id, role: 'admin' }, { userId: viewer.id }],
      sharing: { goals: false },
    });
    for (const ownerId of [viewer.id, admin.id]) {
      const id = await seedAccount(app, withoutGoals, { ownerId });
      expect((await get(`/${id}/both`, viewer)).status).toBe(404);
      expect((await get(`/${id}/both`, admin)).status).toBe(200);
    }
  });

  it('checks the session and the CSRF token before it looks at the record', async () => {
    const anonymous = await request(server).get(`/api/test/accounts/${ofAdmin}`);
    expect(anonymous.status).toBe(401);
    const forged = await request(server)
      .post(`/api/test/accounts/${ofAdmin}`)
      .set({ ...SAME_ORIGIN, Cookie: cookieHeader(session[stranger.id]!.token) });
    expect(forged.status).toBe(403);
    expect(forged.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
  });

  it.each([
    ['a short path that declares no action', () => `/undeclared/${ofAdmin}`],
    ['a public short path', () => `/public/${ofAdmin}`],
    ['a record action without an id', () => '/without-id'],
    ['a handler that takes the record of an unchecked route', () => ''],
  ])('fails closed for %s', async (_, path) => {
    const response = await get(path(), admin);
    expect(response.status).toBe(500);
    expect(response.body).toMatchObject({ code: ErrorCode.INTERNAL_ERROR });
  });
});
