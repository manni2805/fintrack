import { ErrorCode, type MeResponse } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DatabaseConfig } from '../../src/config/app-config.js';
import {
  cookieHeader,
  BLANK_OR_INVISIBLE_EMAILS,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  sessionCookieOf,
  testConfig,
  withSession,
} from './support.js';

const ADMIN = {
  name: 'Erika Musterfrau',
  email: 'erika@example.org',
  password: 'ein langer Satz als Passwort',
  language: 'de',
};

let ipCounter = 0;
const clientIp = () => `192.0.2.${++ipCounter}`;

describe('instance setup and GET /api/config (ADR 0010)', () => {
  let database: DatabaseConfig;
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;

  beforeAll(async () => {
    database = await createTestDatabase();
    app = await createTestApp(testConfig(database, { registrationMode: 'open' }));
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    await app.close();
  });

  const setup = async (body: Record<string, unknown>, ip = clientIp()) => {
    const session = await fetchCsrf(server, { ip });
    const response = await request(server)
      .post('/api/setup')
      .set(withSession(session, ip))
      .send(body);
    return { session, response };
  };

  describe('before the setup', () => {
    it('reports setupRequired and the registration mode of the first start', async () => {
      const response = await request(server).get('/api/config');
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        setupRequired: true,
        registrationMode: 'open',
        localMfa: 'optional',
        mailEnabled: false,
        pushEnabled: false,
        vapidPublicKey: null,
      });
    });

    it('keeps the stored registration mode on later starts', async () => {
      const second = await createTestApp(testConfig(database, { registrationMode: 'closed' }));
      try {
        const response = await request(second.getHttpServer() as App).get('/api/config');
        expect(response.body).toMatchObject({ registrationMode: 'open' });
      } finally {
        await second.close();
      }
    });

    it('needs the CSRF token of a pre-session', async () => {
      const response = await request(server)
        .post('/api/setup')
        .set({ Origin: 'https://fintrack.test', 'Sec-Fetch-Site': 'same-origin' })
        .send(ADMIN);
      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ErrorCode.CSRF_INVALID });
    });

    it.each<[typeof ADMIN & Record<string, unknown>, string, string, object]>([
      [{ ...ADMIN, password: 'zu kurz' }, 'password', 'PASSWORD_TOO_SHORT', { min: 12 }],
      [{ ...ADMIN, password: 'x'.repeat(129) }, 'password', 'PASSWORD_TOO_LONG', { max: 128 }],
      [{ ...ADMIN, password: 'PasswordPassword' }, 'password', 'PASSWORD_TOO_COMMON', {}],
      [{ ...ADMIN, email: 'not-an-address' }, 'email', 'IS_EMAIL', {}],
      [{ ...ADMIN, email: 'er\u0000ika@example.org' }, 'email', 'IS_EMAIL', {}],
      ...BLANK_OR_INVISIBLE_EMAILS.map((email): [typeof ADMIN, string, string, object] => [
        { ...ADMIN, email },
        'email',
        'IS_EMAIL',
        {},
      ]),
      [{ ...ADMIN, name: '   ' }, 'name', 'IS_NOT_EMPTY', {}],
      [{ ...ADMIN, name: 'n'.repeat(101) }, 'name', 'MAX_LENGTH', {}],
      [{ ...ADMIN, name: `${'n'.repeat(99)}\u2764\uFE0F` }, 'name', 'MAX_LENGTH', {}],
      [{ ...ADMIN, name: 'Erika\u0000Muster' }, 'name', 'MATCHES', {}],
      [{ ...ADMIN, language: 'fr' }, 'language', 'IS_IN', {}],
      [{ ...ADMIN, isInstanceAdmin: false }, 'isInstanceAdmin', 'UNKNOWN_FIELD', {}],
    ])('rejects %j with a field error', async (body, field, code, params) => {
      const { response } = await setup(body);
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: { [field]: { code, params } },
      });
      expect(response.text).not.toContain(body.password);
      const users = await dataSource.query('SELECT count(*)::int AS count FROM app_user');
      expect(users).toEqual([{ count: 0 }]);
    });
  });

  describe('POST /api/setup', () => {
    let session: { token: string; csrfToken: string };
    let signedInToken: string;

    beforeAll(async () => {
      const result = await setup({ ...ADMIN, email: '  Erika@Example.org ' });
      session = result.session;
      expect(result.response.status).toBe(200);
      expect(result.response.body).toEqual({ status: 'signedIn' });
      signedInToken = sessionCookieOf(result.response)!;
    });

    it('signs the admin in with a new session; the pre-session is gone', async () => {
      expect(signedInToken).toBeDefined();
      expect(signedInToken).not.toBe(session.token);
      const old = await request(server)
        .get('/api/auth/me')
        .set('Cookie', cookieHeader(session.token));
      expect(old.status).toBe(401);
    });

    it('creates the instance admin, the private household, the membership and the preferences', async () => {
      const response = await request(server)
        .get('/api/auth/me')
        .set('Cookie', cookieHeader(signedInToken));
      expect(response.status).toBe(200);
      const me = response.body as MeResponse;
      expect(me).toEqual({
        user: {
          id: expect.any(String),
          name: ADMIN.name,
          email: 'Erika@Example.org',
          isInstanceAdmin: true,
        },
        preferences: { theme: 'system', accent: 'petrol', palette: 'standard', language: 'de' },
        households: [
          {
            id: expect.any(String),
            name: null,
            isPrivate: true,
            role: 'admin',
            canEdit: true,
            timeZone: 'Europe/Berlin',
          },
        ],
        activeHouseholdId: me.households[0]?.id,
        activeMembership: expect.objectContaining({
          householdId: me.households[0]?.id,
          isPrivate: true,
          role: 'admin',
        }),
      });
      expect(me.user.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
      expect(
        await dataSource.query('SELECT household_id, user_id, display_name FROM person'),
      ).toEqual([{ household_id: me.households[0]?.id, user_id: me.user.id, display_name: null }]);

      const [settings] = await dataSource.query(
        'SELECT setup_completed_at, updated_by, admin_user_id FROM instance_settings',
      );
      expect(settings.admin_user_id).toBe(me.user.id);
      expect(settings.setup_completed_at).toBeInstanceOf(Date);
      expect(settings.updated_by).toBe(me.user.id);
      const [user] = await dataSource.query(
        'SELECT password_hash, password_pepper_id FROM app_user',
      );
      expect(user.password_hash).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
      expect(user.password_pepper_id).toBe(1);
    });

    it('flips setupRequired', async () => {
      const response = await request(server).get('/api/config');
      expect(response.body).toMatchObject({ setupRequired: false });
    });

    it('answers 409 SETUP_ALREADY_COMPLETED once a user exists, and changes nothing', async () => {
      const { response } = await setup({ ...ADMIN, email: 'mallory@example.org' });
      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        code: ErrorCode.SETUP_ALREADY_COMPLETED,
        params: {},
      });
      expect(sessionCookieOf(response)).toBeUndefined();
      const users = await dataSource.query('SELECT count(*)::int AS count FROM app_user');
      expect(users).toEqual([{ count: 1 }]);
    });

    it.each([
      [
        'no administrator',
        'UPDATE instance_settings SET admin_user_id = NULL',
        'ck_instance_settings_setup_has_admin',
      ],
      // As an account deletion does it: the private household first, with the user's own person.
      [
        'no user',
        'DELETE FROM household; DELETE FROM app_user',
        'fk_instance_settings_admin_user_id',
      ],
    ])('is never left with %s: the database refuses it', async (_, change, constraint) => {
      await expect(dataSource.query(change)).rejects.toThrow(constraint);
    });

    // The last test of this database: only somebody who removes the constraint gets this far.
    it('stays closed when no user exists any more', async () => {
      await dataSource.query(
        `ALTER TABLE instance_settings DROP CONSTRAINT ck_instance_settings_setup_has_admin;
         UPDATE instance_settings SET admin_user_id = NULL;
         DELETE FROM household;
         DELETE FROM app_user`,
      );
      const config = await request(server).get('/api/config');
      expect(config.body).toMatchObject({ setupRequired: false });
      const before = await dataSource.query('SELECT id FROM app_user');
      const { response } = await setup({ ...ADMIN, email: 'mallory@example.org' });
      expect(response.status).toBe(409);
      expect(await dataSource.query('SELECT id FROM app_user')).toEqual(before);
    });
  });
});

describe('concurrent instance setup', () => {
  it('lets exactly one of two simultaneous requests create the admin', async () => {
    const app = await createTestApp(testConfig(await createTestDatabase()));
    try {
      const server = app.getHttpServer() as App;
      const first = await fetchCsrf(server, { ip: clientIp() });
      const second = await fetchCsrf(server, { ip: clientIp() });
      const responses = await Promise.all([
        request(server)
          .post('/api/setup')
          .set(withSession(first))
          .send({ ...ADMIN, email: 'first@example.org' }),
        request(server)
          .post('/api/setup')
          .set(withSession(second))
          .send({ ...ADMIN, email: 'second@example.org' }),
      ]);
      expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
      const users = await app.get(DataSource).query('SELECT count(*)::int AS count FROM app_user');
      expect(users).toEqual([{ count: 1 }]);
      const households = await app
        .get(DataSource)
        .query('SELECT count(*)::int AS count FROM household');
      expect(households).toEqual([{ count: 1 }]);
    } finally {
      await app.close();
    }
  });
});
