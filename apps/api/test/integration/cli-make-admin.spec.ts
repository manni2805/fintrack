import type { NestExpressApplication } from '@nestjs/platform-express';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/run-cli.js';
import type { DatabaseConfig } from '../../src/config/app-config.js';
import { type RowLock, whileLocked } from './locks.js';
import { enrolAuthenticator } from './mfa-support.js';
import {
  APP_ORIGIN,
  type SeededUser,
  TestClock,
  auditEvents,
  captureLogs,
  createTestApp,
  createTestDatabase,
  makeAdministrator,
  seedHousehold,
  seedUser,
  setDeactivated,
  signIn,
  testConfig,
} from './support.js';

const SETTINGS_LOCK: RowLock = ['SELECT 1 FROM instance_settings WHERE id = 1 FOR UPDATE', []];
const NO_SECOND_FACTOR =
  'Note: this account has no second factor. The administrator should set up two-factor sign-in in the profile.';

/** The way out when nobody can get in as the administrator any more (ADR 0030). */
describe('make-admin in the CLI', () => {
  const clock = new TestClock(new Date('2026-12-22T09:00:00.000Z'));
  let database: DatabaseConfig;
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let previous: SeededUser;
  let next: SeededUser;
  let counter = 0;

  beforeAll(async () => {
    database = await createTestDatabase();
    app = await createTestApp(testConfig(database), [], { clock });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
  });

  beforeEach(async () => {
    counter += 1;
    previous = await seedUser(app, { email: `previous-${counter}@example.org` });
    next = await seedUser(app, { email: `next-${counter}@example.org` });
    await dataSource.query('DELETE FROM audit_event');
  });

  afterAll(async () => {
    await app.close();
  });

  const makeAdmin = async (email: string) => {
    const out: string[] = [];
    const err: string[] = [];
    let code = -1;
    const logs = await captureLogs(async () => {
      code = await runCli(
        ['make-admin', email],
        () => ({ database, appOrigin: APP_ORIGIN, clock }),
        { out: (text) => out.push(text), err: (text) => err.push(text) },
      );
    });
    return { code, out, err, logs };
  };
  const administrator = async () => {
    const [row] = (await dataSource.query(
      'SELECT admin_user_id, updated_by FROM instance_settings',
    )) as { admin_user_id: string | null; updated_by: string | null }[];
    return row?.admin_user_id;
  };
  const sessionsOf = (userId: string) =>
    dataSource.query('SELECT 1 FROM user_session WHERE user_id = $1', [userId]);
  const transfers = () => auditEvents(app, 'admin.role.transferred');
  /** Which notifications of the administration both have. */
  const told = async () => {
    const rows = (await dataSource.query(
      `SELECT user_id, params ->> 'event' AS event FROM notification
        WHERE kind = 'admin' AND user_id = ANY($1::uuid[])`,
      [[previous.id, next.id]],
    )) as { user_id: string; event: string }[];
    const of = (id: string) => rows.filter((row) => row.user_id === id).map(({ event }) => event);
    return { previous: of(previous.id), next: of(next.id) };
  };

  // The first test: afterwards the instance is set up.
  it('refuses an instance that is not set up, whatever the address', async () => {
    for (const email of [next.email, 'nobody@example.org']) {
      expect(await makeAdmin(email)).toEqual({
        code: 1,
        out: [],
        err: [
          'This FinTrack is not set up yet: open it in the browser, the first account becomes the administrator. Nothing was changed.',
        ],
        logs: '',
      });
    }
    expect(await administrator()).toBeNull();
    expect(await transfers()).toEqual([]);
  });

  it('moves the role and signs only the previous administrator out', async () => {
    await makeAdministrator(dataSource, previous.id);
    await dataSource.query('UPDATE instance_settings SET updated_by = $1', [previous.id]);
    await signIn(server, previous, '203.0.113.1');
    await signIn(server, previous, '203.0.113.2');
    await signIn(server, next, '203.0.113.3');
    await enrolAuthenticator(app, clock, next);

    expect(await makeAdmin(` ${next.email.toUpperCase()}`)).toEqual({
      code: 0,
      out: [],
      err: [
        'This account is the administrator now. The previous administrator was signed out: 2 sessions ended.',
      ],
      logs: '',
    });
    expect(await administrator()).toBe(next.id);
    expect(await sessionsOf(previous.id)).toEqual([]);
    expect(await sessionsOf(next.id)).toHaveLength(1);
    expect(await transfers()).toEqual([
      {
        actor_user_id: null,
        household_id: null,
        target_type: 'app_user',
        target_id: next.id,
        meta: { origin: 'cli', endedSessions: 2, previousAdminId: previous.id },
      },
    ]);
    expect(await dataSource.query('SELECT updated_at, updated_by FROM instance_settings')).toEqual([
      { updated_at: clock.now(), updated_by: null },
    ]);
    // The previous one reads it after the next sign-in.
    expect(await told()).toEqual({ previous: ['roleLost'], next: ['roleReceived'] });
  });

  it('accepts an account without a second factor and recommends one', async () => {
    await makeAdministrator(dataSource, previous.id);
    const { code, out, err } = await makeAdmin(next.email);
    expect(code).toBe(0);
    expect(out).toEqual([]);
    expect(err).toEqual([
      'This account is the administrator now. The previous administrator was signed out: 0 sessions ended.',
      NO_SECOND_FACTOR,
    ]);
    expect(await administrator()).toBe(next.id);
  });

  it('activates a deactivated account, which nobody else could', async () => {
    await makeAdministrator(dataSource, previous.id);
    await setDeactivated(dataSource, next.id);
    const { code, err } = await makeAdmin(next.email);
    expect(code).toBe(0);
    expect(err).toEqual([
      'This account is the administrator now. The previous administrator was signed out: 0 sessions ended.',
      'The account was deactivated and is active again.',
      NO_SECOND_FACTOR,
    ]);
    await signIn(server, next, '203.0.113.9');
    expect(await transfers()).toEqual([
      expect.objectContaining({
        meta: { origin: 'cli', endedSessions: 0, previousAdminId: previous.id, activated: true },
      }),
    ]);
  });

  it('makes an activated account a manager where nobody active is one', async () => {
    await makeAdministrator(dataSource, previous.id);
    const gone = await seedUser(app, { email: `gone-${counter}@example.org` });
    const [alone, managed] = [
      await seedHousehold(app, {
        members: [{ userId: gone.id, role: 'admin' }, { userId: next.id }],
      }),
      await seedHousehold(app, {
        members: [{ userId: previous.id, role: 'admin' }, { userId: next.id }],
      }),
    ];
    await setDeactivated(dataSource, gone.id);
    await setDeactivated(dataSource, next.id);
    expect((await makeAdmin(next.email)).code).toBe(0);
    expect(
      await dataSource.query(
        `SELECT household_id FROM household_member
          WHERE user_id = $1 AND role = 'admin' AND household_id = ANY($2::uuid[])`,
        [next.id, [alone, managed]],
      ),
    ).toEqual([{ household_id: alone }]);
    expect(await auditEvents(app, 'household.member.updated')).toEqual([
      expect.objectContaining({
        household_id: alone,
        target_id: next.id,
        meta: { role: 'admin', reason: 'accountActivated' },
      }),
    ]);
  });

  it('changes nothing if the account is the administrator already', async () => {
    await makeAdministrator(dataSource, next.id);
    await signIn(server, next, '203.0.113.4');
    const { code, out, err } = await makeAdmin(next.email);
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual(['This account is the administrator already. Nothing was changed.']);
    expect(await sessionsOf(next.id)).toHaveLength(1);
    expect(await transfers()).toEqual([]);
    expect(await told()).toEqual({ previous: [], next: [] });
  });

  it('answers an unknown address with exit code 1', async () => {
    await makeAdministrator(dataSource, previous.id);
    const { code, out, err } = await makeAdmin('nobody@example.org');
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toEqual(['No account has this e-mail address.']);
    expect(await administrator()).toBe(previous.id);
  });

  it('notices an account that was deleted while it waited for the settings', async () => {
    await makeAdministrator(dataSource, previous.id);
    const [result] = await whileLocked(
      dataSource,
      SETTINGS_LOCK,
      [() => makeAdmin(next.email)],
      async (runner) => {
        await runner.query('DELETE FROM household WHERE id = $1', [next.householdId]);
        await runner.query('DELETE FROM app_user WHERE id = $1', [next.id]);
      },
    );
    expect(result).toMatchObject({ code: 1, err: ['No account has this e-mail address.'] });
    expect(await administrator()).toBe(previous.id);
  });
});
