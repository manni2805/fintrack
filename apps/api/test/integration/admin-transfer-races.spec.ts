import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/run-cli.js';
import { APP_CONFIG, type AppConfig } from '../../src/config/app-config.js';
import { SETTINGS_LOCK } from './admin-access-tests.js';
import { AdminTestApp } from './admin-support.js';
import { type RowLock, lockWaitStarted, whileLocked } from './locks.js';
import { type Authenticator, enrolAuthenticator } from './mfa-support.js';
import {
  APP_ORIGIN,
  type BrowserSession,
  type SeededUser,
  auditEvents,
  makeAdministrator,
  withSession,
} from './support.js';

type Send = () => PromiseLike<{ status: number }>;

/**
 * The transfer at the same moment as something else that concerns the role or the person (ADR 0030).
 * Both wait for the same row, so the one that is named first also comes first.
 */
describe('the transfer of the role at the same moment as', () => {
  const t = new AdminTestApp();
  let authenticator: Authenticator;
  let person: SeededUser;
  let personApp: Authenticator;
  let personSession: BrowserSession;

  beforeAll(() => t.start());
  afterAll(() => t.app.close());

  const eligible = async () => {
    const user = await t.newUser();
    const session = await t.signIn(user);
    return { user, session, app: await enrolAuthenticator(t.app, t.clock, user) };
  };

  beforeEach(async () => {
    t.clock.advance(15 * 60 * 1000);
    t.admin = await t.newUser('admin');
    await makeAdministrator(t.dataSource, t.admin.id);
    t.session = await t.signIn(t.admin);
    authenticator = await enrolAuthenticator(t.app, t.clock, t.admin);
    ({ user: person, session: personSession, app: personApp } = await eligible());
    await t.dataSource.query('DELETE FROM audit_event');
  });

  const transferTo =
    (user: SeededUser): Send =>
    () =>
      t.call({
        method: 'post',
        path: '/api/admin/transfer',
        body: {
          userId: user.id,
          currentPassword: t.admin.password,
          code: authenticator.code(),
        },
      });
  /** What the person does with the own account, with password and code. */
  const asPerson =
    (path: string): Send =>
    () =>
      request(t.server)
        .post(path)
        .set(withSession(personSession))
        .send({ currentPassword: person.password, code: personApp.code() });
  const administrator = async () => {
    const rows = (await t.dataSource.query('SELECT admin_user_id FROM instance_settings')) as {
      admin_user_id: string | null;
    }[];
    return rows.map((row) => row.admin_user_id);
  };
  /** Who got the role, sorted: events of the same moment have no order. */
  const transfers = async () =>
    (await auditEvents(t.app, 'admin.role.transferred')).map(({ target_id }) => target_id).sort();
  const inOrder = async (lock: RowLock, first: Send, second: Send) =>
    (
      await whileLocked(t.dataSource, lock, [
        first,
        async () => {
          await lockWaitStarted(t.dataSource, 1);
          return second();
        },
      ])
    ).map(({ status }) => status);

  it('another transfer: one succeeds, and there is always one administrator', async () => {
    const { user: other } = await eligible();
    const seen = new Set<string>();
    let done = false;
    const watch = (async () => {
      while (!done) seen.add(JSON.stringify(await administrator()));
    })();
    const statuses = await inOrder(SETTINGS_LOCK, transferTo(person), transferTo(other)).finally(
      () => {
        done = true;
        return watch;
      },
    );
    seen.add(JSON.stringify(await administrator()));
    expect(statuses).toEqual([204, 403]);
    expect([...seen]).toEqual([JSON.stringify([t.admin.id]), JSON.stringify([person.id])]);
    expect(await transfers()).toEqual([person.id]);
  });

  describe('make-admin', () => {
    let third: SeededUser;
    const makeAdmin: Send = async () => {
      const { database } = t.app.get<AppConfig>(APP_CONFIG);
      const status = await runCli(
        ['make-admin', third.email],
        () => ({ database, appOrigin: APP_ORIGIN, clock: t.clock }),
        { out: () => undefined, err: () => undefined },
      );
      return { status };
    };

    beforeEach(async () => {
      third = await t.newUser('third');
    });

    it('after it: the operator has the last word', async () => {
      expect(await inOrder(SETTINGS_LOCK, transferTo(person), makeAdmin)).toEqual([204, 0]);
      expect(await administrator()).toEqual([third.id]);
      expect(await transfers()).toEqual([person.id, third.id].sort());
      // The one it was taken from is the one who had just received it.
      expect(await t.sessionsOf(person.id)).toEqual([]);
    });

    it('before it: the role is gone', async () => {
      expect(await inOrder(SETTINGS_LOCK, makeAdmin, transferTo(person))).toEqual([0, 403]);
      expect(await administrator()).toEqual([third.id]);
      expect(await transfers()).toEqual([third.id]);
    });
  });

  const personLock = (): RowLock => [
    'SELECT 1 FROM app_user WHERE id = $1 FOR NO KEY UPDATE',
    [person.id],
  ];
  const deactivate: Send = () => t.post(person.id, 'deactivate');

  it.each<[string, () => RowLock, Send, number, number]>([
    ['the deactivation of the person', () => SETTINGS_LOCK, deactivate, 204, 403],
    [
      'the deletion of the person',
      () => SETTINGS_LOCK,
      asPerson('/api/auth/account/deletion'),
      204,
      409,
    ],
    // Allowed for the administrator as well: only the transfer asks for a second factor.
    [
      'turning off the second factor of the person',
      personLock,
      asPerson('/api/me/mfa/turn-off'),
      204,
      204,
    ],
  ])('%s, in both orders', async (_, lock, change, alone, afterwards) => {
    expect(await inOrder(lock(), change, transferTo(person))).toEqual([alone, 409]);
    expect(await administrator()).toEqual([t.admin.id]);
    expect(await transfers()).toEqual([]);

    ({ user: person, session: personSession, app: personApp } = await eligible());
    expect(await inOrder(lock(), transferTo(person), change)).toEqual([204, afterwards]);
    expect(await administrator()).toEqual([person.id]);
    expect(await transfers()).toEqual([person.id]);
    expect(
      await t.dataSource.query('SELECT 1 FROM app_user WHERE id = $1 AND deactivated_at IS NULL', [
        person.id,
      ]),
    ).toHaveLength(1);
  });
});
