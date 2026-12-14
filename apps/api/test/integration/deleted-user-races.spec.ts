import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { HouseholdInvitationsService } from '../../src/households/household-invitations.service.js';
import { MailDeliveryError, MailService } from '../../src/mail/mail.service.js';
import { type RowLock, householdLock, whileLocked } from './locks.js';
import { mailpitSmtp } from './mailpit.js';
import {
  type BrowserSession,
  type SeededUser,
  auditEvents,
  createTestApp,
  createTestDatabase,
  seedHousehold,
  seedUser,
  signIn,
  testConfig,
  withSession,
} from './support.js';

/**
 * Requests of a user whose account is deleted at the same time. A second connection holds the lock a
 * deletion takes, deletes the user while the request waits, and commits. Whoever locks a row that
 * belongs to the user before the user's own row runs into a deadlock here.
 */
describe('requests of a user who is deleted meanwhile', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let user: SeededUser;
  let other: SeededUser;
  let session: BrowserSession;
  let counter = 0;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase(), { smtp: mailpitSmtp() }));
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    other = await seedUser(app, { email: 'stays@example.org' });
  });

  beforeEach(async () => {
    const ip = `192.0.2.${++counter}`;
    user = await seedUser(app, { email: `goes-${counter}@example.org` });
    session = await signIn(server, user, ip);
  });

  afterAll(async () => {
    await app.close();
  });

  const userLock = (): RowLock => ['SELECT 1 FROM app_user WHERE id = $1 FOR UPDATE', [user.id]];
  const send = (method: 'post' | 'put' | 'patch' | 'delete', path: string, body?: object) =>
    request(server)[method](`/api${path}`).set(withSession(session)).send(body);

  const whileDeleted = async (start: () => PromiseLike<request.Response>) => {
    const [response] = await whileLocked(dataSource, userLock(), [start], (runner) =>
      runner.query('DELETE FROM app_user WHERE id = $1', [user.id]),
    );
    return response!;
  };
  const expectSignedOut = (response: request.Response) => {
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
  };

  it.each([
    ['signs out', () => send('post', '/auth/logout')],
    ['ends other sessions', () => send('delete', '/me/sessions')],
    [
      'changes the password',
      () =>
        send('put', '/auth/password', {
          currentPassword: user.password,
          newPassword: 'a fresh and rather long passphrase',
        }),
    ],
    [
      'changes the active household',
      () => send('patch', '/me/preferences', { activeHouseholdId: user.householdId }),
    ],
    ['changes the theme', () => send('patch', '/me/preferences', { theme: 'dark' })],
  ])('answers 401 to a user who %s', async (_, start) => {
    expectSignedOut(await whileDeleted(start));
  });

  it('answers 401 to a user who ends this session', async () => {
    const [row] = (await dataSource.query('SELECT public_id FROM user_session WHERE user_id = $1', [
      user.id,
    ])) as { public_id: string }[];
    expectSignedOut(await whileDeleted(() => send('delete', `/me/sessions/${row!.public_id}`)));
  });

  it('creates no household', async () => {
    expectSignedOut(await whileDeleted(() => send('post', '/households', { name: 'Zu spät' })));
    expect(await dataSource.query(`SELECT id FROM household WHERE name = 'Zu spät'`)).toEqual([]);
  });

  it('joins no household; the invitation stays usable', async () => {
    const shared = await seedHousehold(app, {
      members: [
        { userId: other.id, role: 'admin' },
        { userId: user.id, role: 'admin' },
      ],
    });
    // Created by the same user, so the deletion changes the row of the invitation as well.
    const { id, token } = await app
      .get(HouseholdInvitationsService)
      .create(shared, user.id, { canEdit: false });
    await dataSource.query(
      'DELETE FROM household_member WHERE user_id = $1 AND household_id = $2',
      [user.id, shared],
    );
    expectSignedOut(await whileDeleted(() => send('post', '/invitations/accept', { token })));
    expect(
      await dataSource.query(
        'SELECT accepted_at, created_by FROM household_invitation WHERE id = $1',
        [id],
      ),
    ).toEqual([{ accepted_at: null, created_by: null }]);
  });

  it('chooses no household the user was removed from meanwhile', async () => {
    const shared = await seedHousehold(app, {
      members: [{ userId: other.id, role: 'admin' }, { userId: user.id }],
    });
    const [response] = await whileLocked(
      dataSource,
      householdLock(shared),
      [() => send('patch', '/me/preferences', { activeHouseholdId: shared })],
      async (runner) => {
        // What ending a membership does under the lock of the household.
        await runner.query(
          'DELETE FROM household_member WHERE user_id = $1 AND household_id = $2',
          [user.id, shared],
        );
        await runner.query(
          'UPDATE user_preferences SET active_household_id = NULL WHERE user_id = $1',
          [user.id],
        );
      },
    );
    expect(response!.status).toBe(404);
  });

  it('takes an invitation back that could not be mailed', async () => {
    const shared = await seedHousehold(app, {
      members: [
        { userId: other.id, role: 'admin' },
        { userId: user.id, role: 'admin' },
      ],
    });
    const mail = vi
      .spyOn(app.get(MailService), 'sendHouseholdInvitation')
      .mockImplementation(async () => {
        await dataSource.query('DELETE FROM app_user WHERE id = $1', [user.id]);
        throw new MailDeliveryError('connection', null);
      });
    const response = await send('post', `/households/${shared}/invitations`, {
      canEdit: false,
      email: 'nobody@example.test',
    });
    mail.mockRestore();
    expect(response.status).toBe(503);
    expect(
      await dataSource.query('SELECT id FROM household_invitation WHERE household_id = $1', [
        shared,
      ]),
    ).toEqual([]);
    expect(await auditEvents(app, 'invitation.household.mailFailed')).toEqual([
      expect.objectContaining({ actor_user_id: null, household_id: shared }),
    ]);
  });
});
