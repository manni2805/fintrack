import { createHash } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CliContext, runCli } from '../../src/cli/run-cli.js';
import { ConfigError, type DatabaseConfig } from '../../src/config/app-config.js';
import { enrolAuthenticator } from './mfa-support.js';
import {
  APP_ORIGIN,
  type SeededUser,
  TestClock,
  captureLogs,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedUser,
  signIn,
  testConfig,
  withSession,
} from './support.js';

const DAY = 24 * 60 * 60 * 1000;
const sha256 = (value: string) => createHash('sha256').update(value).digest();

describe('CLI in the api image (ADR 0001, ADR 0010)', () => {
  let database: DatabaseConfig;
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let erika: SeededUser;
  const clock = new TestClock(new Date('2026-12-10T10:00:00.000Z'));

  beforeAll(async () => {
    database = await createTestDatabase();
    app = await createTestApp(testConfig(database), [], { clock });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    erika = await seedUser(app, { email: 'Erika@Example.org' });
  });

  afterAll(async () => {
    await app.close();
  });

  const context = (): CliContext => ({ database, appOrigin: APP_ORIGIN, clock });

  /** Runs a command; returns its exit code, stdout, stderr and everything the process wrote. */
  const cli = async (argv: string[], load: () => CliContext = context) => {
    const out: string[] = [];
    const err: string[] = [];
    let code = -1;
    const logs = await captureLogs(async () => {
      code = await runCli(argv, load, {
        out: (text) => out.push(text),
        err: (text) => err.push(text),
      });
    });
    return { code, out, err, logs };
  };

  const tokenOf = (link: string) => link.split('#token=')[1]!;

  const auditRows = (action: string) =>
    dataSource.query(
      'SELECT actor_user_id, target_type, target_id, meta FROM audit_event WHERE action = $1 ORDER BY occurred_at, id',
      [action],
    );

  /** The audit events of an action about one target (the test clock gives many rows the same time). */
  const auditRowsFor = (action: string, targetId: string) =>
    dataSource.query(
      'SELECT actor_user_id, target_type, target_id, meta FROM audit_event WHERE action = $1 AND target_id = $2',
      [action, targetId],
    );

  describe('invite', () => {
    it('prints one invitation link and stores only the hash of its token', async () => {
      const { code, out, err, logs } = await cli(['invite']);
      expect(code).toBe(0);
      expect(out).toHaveLength(1);
      expect(out[0]).toMatch(/^https:\/\/fintrack\.test\/invitation#token=[A-Za-z0-9_-]{43}$/);
      const token = tokenOf(out[0]!);
      expect(err.join('\n')).not.toContain(token);
      expect(logs).toBe('');

      const [row] = await dataSource.query(
        'SELECT id, email, created_by, created_at, expires_at FROM app_invitation WHERE token_hash = $1',
        [sha256(token)],
      );
      expect(row).toEqual({
        id: expect.any(String),
        email: null,
        created_by: null,
        created_at: clock.now(),
        expires_at: new Date(clock.now().getTime() + 7 * DAY),
      });
      expect(await auditRowsFor('invitation.app.created', row.id)).toEqual([
        {
          actor_user_id: null,
          target_type: 'app_invitation',
          target_id: row.id,
          meta: { origin: 'cli', boundToEmail: false },
        },
      ]);

      // The link works for sign-up in invite mode.
      const pre = await fetchCsrf(server, { ip: '203.0.113.10' });
      const signUp = await request(server).post('/api/auth/register').set(withSession(pre)).send({
        name: 'Lena Beispiel',
        email: 'lena@example.org',
        password: 'ein langer Satz als Passwort',
        language: 'de',
        invitationToken: token,
      });
      expect(signUp.status).toBe(200);
    });

    it('binds the invitation to a normalised address without logging or auditing it', async () => {
      const { code, out, err } = await cli(['invite', '--email', '  Lisa@Example.org ']);
      expect(code).toBe(0);
      const [row] = await dataSource.query(
        'SELECT id, email FROM app_invitation WHERE token_hash = $1',
        [sha256(tokenOf(out[0]!))],
      );
      expect(row.email).toBe('Lisa@Example.org');
      expect(err.join('\n')).not.toMatch(/lisa@example\.org/i);
      const events = await auditRowsFor('invitation.app.created', row.id);
      expect(events).toMatchObject([{ meta: { origin: 'cli', boundToEmail: true } }]);
      expect(JSON.stringify(await auditRows('invitation.app.created'))).not.toMatch(/lisa/i);
    });

    it('notes on stderr that app invitations are meant for invite mode', async () => {
      await dataSource.query(`UPDATE instance_settings SET registration_mode = 'closed'`);
      try {
        const { code, out, err } = await cli(['invite']);
        expect(code).toBe(0);
        expect(out).toHaveLength(1);
        expect(err.join('\n')).toContain('the registration mode is "closed"');
      } finally {
        await dataSource.query(`UPDATE instance_settings SET registration_mode = 'invite'`);
      }
    });

    it('rejects an invalid address with exit code 2 and creates nothing', async () => {
      const before = await dataSource.query('SELECT count(*)::int AS count FROM app_invitation');
      const { code, out, err } = await cli(['invite', '--email', 'not-an-address']);
      expect(code).toBe(2);
      expect(out).toEqual([]);
      expect(err.join('\n')).toContain('Not a valid e-mail address.');
      expect(await dataSource.query('SELECT count(*)::int AS count FROM app_invitation')).toEqual(
        before,
      );
    });
  });

  describe('reset-link', () => {
    it('prints one reset link valid for 24 hours that works once', async () => {
      const { code, out, err, logs } = await cli(['reset-link', ' erika@EXAMPLE.org']);
      expect(code).toBe(0);
      expect(out).toHaveLength(1);
      expect(out[0]).toMatch(/^https:\/\/fintrack\.test\/reset-password#token=[A-Za-z0-9_-]{43}$/);
      const token = tokenOf(out[0]!);
      expect(err.join('\n')).not.toContain(token);
      expect(logs).toBe('');

      const [row] = await dataSource.query(
        'SELECT user_id, origin, created_by, expires_at, used_at FROM password_reset_token WHERE token_hash = $1',
        [sha256(token)],
      );
      expect(row).toEqual({
        user_id: erika.id,
        origin: 'cli',
        created_by: null,
        expires_at: new Date(clock.now().getTime() + DAY),
        used_at: null,
      });
      expect(await auditRowsFor('auth.password.resetLinkCreated', erika.id)).toContainEqual({
        actor_user_id: null,
        target_type: 'app_user',
        target_id: erika.id,
        meta: { origin: 'cli' },
      });

      const pre = await fetchCsrf(server, { ip: '203.0.113.20' });
      const reset = await request(server)
        .post('/api/auth/password/reset')
        .set(withSession(pre))
        .send({ token, password: 'a new passphrase from the cli' });
      expect(reset.status).toBe(204);
    });

    it('replaces the older unused link of the account', async () => {
      const first = tokenOf((await cli(['reset-link', erika.email])).out[0]!);
      const second = tokenOf((await cli(['reset-link', erika.email])).out[0]!);
      const pre = await fetchCsrf(server, { ip: '203.0.113.21' });
      const old = await request(server)
        .post('/api/auth/password/reset')
        .set(withSession(pre))
        .send({ token: first, password: 'a passphrase for the old link' });
      expect(old.status).toBe(404);
      expect(old.body).toMatchObject({ code: ErrorCode.RESET_TOKEN_INVALID });
      const current = await request(server)
        .post('/api/auth/password/reset')
        .set(withSession(pre))
        .send({ token: second, password: 'a passphrase for the new link' });
      expect(current.status).toBe(204);
    });

    it('answers an unknown address with exit code 1 and creates nothing', async () => {
      const before = await auditRows('auth.password.resetLinkCreated');
      const { code, out, err } = await cli(['reset-link', 'nobody@example.org']);
      expect(code).toBe(1);
      expect(out).toEqual([]);
      expect(err).toEqual(['No account has this e-mail address.']);
      expect(await auditRows('auth.password.resetLinkCreated')).toEqual(before);
    });

    it('rejects a missing address with exit code 2', async () => {
      const { code, out } = await cli(['reset-link']);
      expect(code).toBe(2);
      expect(out).toEqual([]);
    });
  });

  describe('mfa-reset', () => {
    const rowsOf = (userId: string) =>
      dataSource.query(
        `SELECT 'totp' AS kind FROM user_totp WHERE user_id = $1
         UNION ALL SELECT 'code' FROM user_recovery_code WHERE user_id = $1
         UNION ALL SELECT 'session' FROM user_session WHERE user_id = $1 OR pending_user_id = $1`,
        [userId],
      );

    it('removes the second factor and ends every session and pending sign-in', async () => {
      const max = await seedUser(app, { email: 'max@example.org' });
      const other = await seedUser(app, { email: 'other@example.org' });
      await signIn(server, max, '203.0.113.30');
      await enrolAuthenticator(app, clock, max);
      await enrolAuthenticator(app, clock, other);
      const pre = await fetchCsrf(server, { ip: '203.0.113.31' });
      const login = () =>
        request(server)
          .post('/api/auth/login')
          .set(withSession(pre))
          .send({ email: max.email, password: max.password });
      expect((await login()).body).toEqual({ status: 'mfaRequired' });

      const { code, out, err, logs } = await cli(['mfa-reset', 'MAX@example.org']);
      expect(code).toBe(0);
      expect(out).toEqual([]);
      expect(err).toEqual([
        'Second factor and recovery codes removed; 1 session ended. The password is unchanged.',
      ]);
      expect(logs).toBe('');
      expect(await rowsOf(max.id)).toEqual([]);
      expect(await rowsOf(other.id)).toHaveLength(11);
      expect(await auditRowsFor('auth.mfa.reset', max.id)).toEqual([
        {
          actor_user_id: null,
          target_type: 'app_user',
          target_id: max.id,
          meta: { origin: 'cli', endedSessions: 1 },
        },
      ]);

      const again = await fetchCsrf(server, { ip: '203.0.113.32' });
      const signedIn = await request(server)
        .post('/api/auth/login')
        .set(withSession(again))
        .send({ email: max.email, password: max.password });
      expect(signedIn.body).toEqual({ status: 'signedIn' });
    });

    it('changes nothing for an account without a second factor', async () => {
      const plain = await seedUser(app, { email: 'plain@example.org' });
      await signIn(server, plain, '203.0.113.33');
      const { code, out, err } = await cli(['mfa-reset', plain.email]);
      expect(code).toBe(1);
      expect(out).toEqual([]);
      expect(err).toEqual(['This account has no second factor. Nothing was changed.']);
      expect(await rowsOf(plain.id)).toEqual([{ kind: 'session' }]);
      expect(await auditRowsFor('auth.mfa.reset', plain.id)).toEqual([]);
    });

    it('answers an unknown address with exit code 1', async () => {
      const { code, err } = await cli(['mfa-reset', 'nobody@example.org']);
      expect(code).toBe(1);
      expect(err).toEqual(['No account has this e-mail address.']);
    });
  });

  it('answers an invalid configuration with exit code 1, naming no value', async () => {
    const { code, out, err } = await cli(['invite'], () => {
      throw new ConfigError(['APP_URL is required']);
    });
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual(['Invalid configuration:\n  - APP_URL is required']);
  });

  it('refuses to work on a database with pending migrations', async () => {
    const empty = await createTestDatabase();
    const { code, out, err } = await cli(['invite'], () => ({
      database: empty,
      appOrigin: APP_ORIGIN,
      clock,
    }));
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual([
      'Failed: The database schema is not up to date: run the migrations first',
    ]);
  });
});
