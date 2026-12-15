import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AccountRemoval } from '../../src/account/account-removal.service.js';
import { HouseholdInvitationsService } from '../../src/households/household-invitations.service.js';
import { householdLock, whileLocked } from './locks.js';
import {
  type BrowserSession,
  type SeededUser,
  TestClock,
  auditEvents,
  createTestApp,
  createTestDatabase,
  seedHousehold,
  seedUser,
  signIn,
  testConfig,
  withSession,
} from './support.js';

const DAY = 24 * 60 * 60 * 1000;

/** An invitation ends with the membership of the admin who sent it (ADR 0011). */
describe('open invitations of somebody who is no longer an admin', () => {
  const clock = new TestClock(new Date('2026-12-15T09:00:00.000Z'));
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let sender: SeededUser;
  let other: SeededUser;
  let session: Record<'sender' | 'other', BrowserSession>;
  let shared: string;
  let counter = 0;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
  });

  beforeEach(async () => {
    counter += 1;
    sender = await seedUser(app, { email: `sender-${counter}@example.org` });
    other = await seedUser(app, { email: `other-${counter}@example.org` });
    session = {
      sender: await signIn(server, sender, `192.0.2.${counter}`),
      other: await signIn(server, other, `198.51.100.${counter}`),
    };
    shared = await seedHousehold(app, {
      members: [
        { userId: sender.id, role: 'admin' },
        { userId: other.id, role: 'admin' },
      ],
    });
    await dataSource.query('DELETE FROM audit_event');
  });

  afterAll(async () => {
    await app.close();
  });

  const send = (
    as: 'sender' | 'other',
    method: 'post' | 'patch' | 'delete',
    path: string,
    body?: object,
  ) => request(server)[method](`/api${path}`).set(withSession(session[as])).send(body);
  const invite = (householdId: string, by: SeededUser) =>
    app.get(HouseholdInvitationsService).create(householdId, by.id, { canEdit: true });
  const member = () => `/households/${shared}/members/${sender.id}`;
  const revokedAt = async (id: string) => {
    const [row] = (await dataSource.query(
      'SELECT revoked_at FROM household_invitation WHERE id = $1',
      [id],
    )) as { revoked_at: Date | null }[];
    return row!.revoked_at;
  };

  const ways: [string, () => PromiseLike<unknown>, 'sender' | 'other' | null, string][] = [
    ['leaves', () => send('sender', 'post', `/households/${shared}/leave`), 'sender', 'memberLeft'],
    ['is removed', () => send('other', 'delete', member()), 'other', 'memberRemoved'],
    [
      'becomes a member',
      () => send('other', 'patch', member(), { role: 'member' }),
      'other',
      'memberDemoted',
    ],
    [
      'deletes the account',
      () => app.get(AccountRemoval).remove(sender.id, '192.0.2.1', async () => null),
      null,
      'accountDeleted',
    ],
  ];

  it.each(ways)('are revoked when the sender %s', async (_, act, actor, reason) => {
    const link = await invite(shared, sender);
    const [bound] = (await dataSource.query(
      `INSERT INTO household_invitation
         (id, household_id, email, via, token_hash, can_edit, created_by, created_at, expires_at)
       VALUES (gen_random_uuid(), $1, 'someone@example.org', 'email', sha256($2), false, $3, $4, $5)
       RETURNING id`,
      [shared, Buffer.from(shared), sender.id, clock.now(), new Date(clock.now().getTime() + DAY)],
    )) as { id: string }[];
    const colleague = await invite(shared, other);
    await act();
    expect(await revokedAt(link.id)).toEqual(clock.now());
    expect(await revokedAt(bound!.id)).toEqual(clock.now());
    expect(await revokedAt(colleague.id)).toBeNull();

    const events = await auditEvents(app, 'invitation.household.revoked');
    const expected = [link.id, bound!.id].map((id) => ({
      actor_user_id: actor === null ? null : { sender, other }[actor].id,
      household_id: shared,
      target_type: 'household_invitation',
      target_id: id,
      meta: { reason },
    }));
    expect(events).toHaveLength(2);
    expect(events).toEqual(expect.arrayContaining(expected));
  });

  it('do not let a removed admin back in', async () => {
    const { token } = await invite(shared, sender);
    expect((await send('other', 'delete', member())).status).toBe(204);
    const response = await send('sender', 'post', '/invitations/accept', { token });
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: ErrorCode.INVITATION_INVALID });
  });

  it('do not let a removed admin back in with a link renewed for a colleague', async () => {
    const { id } = await invite(shared, other);
    const renewed = await send('sender', 'post', `/households/${shared}/invitations/${id}/renew`);
    const token = (renewed.body as { link: string }).link.split('#token=')[1];
    expect((await send('other', 'delete', member())).status).toBe(204);
    expect((await send('sender', 'post', '/invitations/accept', { token })).status).toBe(404);
  });

  it('leave finished ones and other households alone', async () => {
    const expired = await invite(shared, sender);
    clock.advance(8 * DAY);
    const accepted = await invite(shared, sender);
    const joiner = await seedUser(app, { email: `joiner-${counter}@example.org` });
    await app.get(HouseholdInvitationsService).accept(joiner.id, accepted.token);
    const elsewhere = await seedHousehold(app, { members: [{ userId: sender.id, role: 'admin' }] });
    const foreign = await invite(elsewhere, sender);
    session.other = await signIn(server, other, `198.51.100.${counter}`);
    expect((await send('other', 'delete', member())).status).toBe(204);
    for (const { id } of [expired, accepted, foreign]) expect(await revokedAt(id)).toBeNull();
    expect(await auditEvents(app, 'invitation.household.revoked')).toEqual([]);
  });

  it('stay when the role does not change', async () => {
    const { id } = await invite(shared, sender);
    for (const changes of [{ canEdit: true }, { role: 'admin' }]) {
      expect((await send('other', 'patch', member(), changes)).status).toBe(200);
    }
    expect(await revokedAt(id)).toBeNull();
  });

  it('are not left over when the sender invites and is removed at the same time', async () => {
    for (let round = 0; round < 3; round += 1) {
      const requests: (() => PromiseLike<unknown>)[] = [
        () => invite(shared, sender).catch(() => undefined),
        () => send('other', 'delete', member()),
      ];
      // Who comes first does not matter: created and revoked, or refused.
      await whileLocked(
        dataSource,
        householdLock(shared),
        round % 2 === 0 ? requests : requests.reverse(),
      );
      const open = await dataSource.query(
        `SELECT id FROM household_invitation
          WHERE household_id = $1 AND created_by = $2 AND revoked_at IS NULL`,
        [shared, sender.id],
      );
      expect(open).toEqual([]);
      await dataSource.query(
        `INSERT INTO household_member (household_id, user_id, role, can_edit, joined_at)
         VALUES ($1, $2, 'admin', false, now())`,
        [shared, sender.id],
      );
    }
  });
});
