import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HouseholdInvitationsService } from '../../src/households/household-invitations.service.js';
import { linkToken, mailpitSmtp, mailsTo, waitForMail, waitForMails } from './mailpit.js';
import {
  type BrowserSession,
  type SeededUser,
  TestClock,
  auditEvents,
  captureLogs,
  BLANK_OR_INVISIBLE_EMAILS,
  createTestApp,
  createTestDatabase,
  fetchCsrf,
  seedHousehold,
  seedUser,
  setDeactivated,
  signIn,
  testConfig,
  withSession,
} from './support.js';

interface InvitationBody {
  id: string;
  via: string;
  email: string | null;
  status: string;
  canEdit: boolean;
  invitedByName: string | null;
  link: string | null;
}

let counter = 0;
/** A fresh invitee address per test: parallel files and tests never share a mailbox. */
const invitee = (name: string) => `hh-${name}-${++counter}@example.test`;

/**
 * Well inside a minute, a quarter of an hour and an hour: the mail limits count per fixed window,
 * and a run on the wall clock that crossed a boundary got 201 where it expected 429.
 */
const FIXED_TIME = new Date('2026-12-14T10:20:30.000Z');

describe('household invitations by e-mail (B20, B21, ADR 0001, ADR 0010)', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let admin: SeededUser;
  let member: SeededUser;
  let stranger: SeededUser;
  const session: Record<string, BrowserSession> = {};
  let shared: string;
  let strangerShared: string;
  const clock = new TestClock(FIXED_TIME);

  beforeAll(async () => {
    const config = testConfig(await createTestDatabase(), { smtp: mailpitSmtp() });
    app = await createTestApp(config, [], { clock });
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    admin = await seedUser(app, { email: 'hh-admin@example.test', name: 'Anna Admin' });
    member = await seedUser(app, { email: 'hh-member@example.test' });
    stranger = await seedUser(app, { email: 'hh-stranger@example.test' });
    for (const user of [admin, member, stranger]) session[user.id] = await signIn(server, user);
    await dataSource.query(`UPDATE user_preferences SET language_code = 'de' WHERE user_id = $1`, [
      admin.id,
    ]);
    strangerShared = await seedHousehold(app, {
      members: [{ userId: stranger.id, role: 'admin' }],
    });
  });

  beforeEach(async () => {
    shared = await seedHousehold(app, {
      name: 'Wir zwei',
      members: [
        { userId: admin.id, role: 'admin', canEdit: true },
        { userId: member.id, role: 'member', canEdit: true },
      ],
    });
    await dataSource.query('DELETE FROM rate_limit_counter');
    clock.set(FIXED_TIME);
  });

  afterAll(async () => {
    await app.close();
  });

  const as = (user: SeededUser) => withSession(session[user.id]!);
  const base = (hid: string) => `/api/households/${hid}/invitations`;
  const create = (hid: string, user: SeededUser, body: object) =>
    request(server).post(base(hid)).set(as(user)).send(body);
  const renew = (hid: string, id: string, user: SeededUser) =>
    request(server)
      .post(`${base(hid)}/${id}/renew`)
      .set(as(user))
      .send();
  const preview = async (token: string) => {
    const pre = await fetchCsrf(server);
    return request(server).post('/api/invitations/preview').set(withSession(pre)).send({ token });
  };
  const verifiedAt = async (userId: string) => {
    const [row] = (await dataSource.query('SELECT email_verified_at FROM app_user WHERE id = $1', [
      userId,
    ])) as { email_verified_at: Date | null }[];
    return row?.email_verified_at ?? null;
  };
  const accept = (user: SeededUser, token: string) =>
    request(server).post('/api/invitations/accept').set(as(user)).send({ token });

  it('binds the invitation to the address, mails the link and never returns it', async () => {
    const address = invitee('create');
    const response = await create(shared, admin, { canEdit: true, email: ` ${address} ` });
    expect(response.status).toBe(201);
    expect(response.headers['cache-control']).toBe('no-store');
    const body = response.body as InvitationBody;
    expect(body).toMatchObject({
      via: 'email',
      email: address,
      status: 'pending',
      canEdit: true,
      invitedByName: 'Anna Admin',
      link: null,
    });

    const message = await waitForMail(address);
    expect(message.To).toEqual([{ Name: '', Address: address }]);
    // The inviter's language (ADR 0001).
    expect(message.Subject).toBe('FinTrack: Einladung in einen Haushalt');
    expect(message.Text).toContain(
      'Anna Admin lädt dich in den Haushalt „Wir zwei“ in FinTrack ein (darf bearbeiten).',
    );
    const token = linkToken(message, 'invitation');
    expect(JSON.stringify(response.body)).not.toContain(token);

    const list = await request(server).get(base(shared)).set(as(admin));
    expect(list.body).toMatchObject({ items: [{ id: body.id, via: 'email', email: address }] });
    expect(JSON.stringify(list.body)).not.toContain(token);

    expect(await preview(token)).toMatchObject({ status: 200, body: { boundToEmail: true } });
    expect(await auditEvents(app, 'invitation.household.created')).toContainEqual({
      actor_user_id: admin.id,
      household_id: shared,
      target_type: 'household_invitation',
      target_id: body.id,
      meta: { via: 'email', canEdit: true },
    });
  });

  it('is accepted only by the account with that address', async () => {
    const address = invitee('accept');
    await create(shared, admin, { canEdit: false, email: address });
    const token = linkToken(await waitForMail(address), 'invitation');

    const wrong = await accept(stranger, token);
    expect(wrong.status).toBe(403);
    expect(wrong.body).toMatchObject({ code: ErrorCode.INVITATION_EMAIL_MISMATCH });

    const invited = await seedUser(app, { email: address.toUpperCase() });
    session[invited.id] = await signIn(server, invited);
    const right = await accept(invited, token);
    expect(right.status).toBe(200);
    expect(right.body).toMatchObject({ id: shared, role: 'member', canEdit: false });
    // The mailed link proves the address: it counts as verified from now on.
    expect(await verifiedAt(invited.id)).toBeInstanceOf(Date);
    expect(await verifiedAt(stranger.id)).toBeNull();
  });

  it('verifies the address in join() only for the account with the bound address', async () => {
    const address = invitee('join-guard');
    const created = (await create(shared, admin, { canEdit: false, email: address })).body as {
      id: string;
    };
    const [row] = (await dataSource.query(
      'SELECT token_hash FROM household_invitation WHERE id = $1',
      [created.id],
    )) as { token_hash: Buffer }[];
    const outsider = await seedUser(app, { email: invitee('join-outsider') });
    // A caller that forgot the address check must still not verify another address.
    await dataSource.transaction((manager) =>
      app.get(HouseholdInvitationsService).join(
        manager,
        {
          id: created.id,
          tokenHash: row!.token_hash,
          householdId: shared,
          canEdit: false,
          via: 'email',
        },
        outsider.id,
      ),
    );
    expect(await verifiedAt(outsider.id)).toBeNull();
  });

  it('verifies no address when a link invitation is accepted', async () => {
    const link = (await create(shared, admin, { canEdit: false })).body as { link: string };
    const joiner = await seedUser(app, { email: invitee('link-joiner') });
    session[joiner.id] = await signIn(server, joiner);
    expect((await accept(joiner, link.link.split('#token=')[1]!)).status).toBe(200);
    expect(await verifiedAt(joiner.id)).toBeNull();
  });

  it('mails a new link on renew; the old one stops working at once', async () => {
    const address = invitee('renew');
    const created = (await create(shared, admin, { canEdit: false, email: address }))
      .body as InvitationBody;
    const older = linkToken(await waitForMail(address), 'invitation');

    const response = await renew(shared, created.id, admin);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      id: created.id,
      via: 'email',
      email: address,
      link: null,
    });
    const [, second] = await waitForMails(address, 2);
    const newer = linkToken(second!, 'invitation');
    expect(newer).not.toBe(older);
    expect((await preview(older)).status).toBe(404);
    expect((await preview(newer)).status).toBe(200);
  });

  it('answers 404 to an admin of another household and sends nothing', async () => {
    const address = invitee('foreign');
    const created = await create(strangerShared, admin, { canEdit: false, email: address });
    expect(created.status).toBe(404);

    const own = (await create(shared, admin, { canEdit: false, email: address }))
      .body as InvitationBody;
    await waitForMail(address);
    expect((await renew(strangerShared, own.id, stranger)).status).toBe(404);
    expect((await renew(shared, own.id, stranger)).status).toBe(404);
    expect(await mailsTo(address)).toHaveLength(1);
  });

  it('answers 403 to a member who is not an admin and sends nothing', async () => {
    const address = invitee('member');
    const response = await create(shared, member, { canEdit: false, email: address });
    expect(response.status).toBe(403);
    expect(await mailsTo(address)).toHaveLength(0);
  });

  it.each(['lena', 'lena\u0000@example.org', ...BLANK_OR_INVISIBLE_EMAILS])(
    'refuses the address %j and creates no invitation',
    async (email) => {
      const response = await create(shared, admin, { canEdit: false, email });
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: { email: { code: 'IS_EMAIL' } },
      });
      const rows = await dataSource.query(
        'SELECT 1 FROM household_invitation WHERE household_id = $1',
        [shared],
      );
      expect(rows).toEqual([]);
    },
  );

  it('answers many parallel e-mail invitations to one household (no pool starvation)', async () => {
    const addresses = Array.from({ length: 15 }, () => invitee('parallel'));
    const responses = await Promise.all(
      addresses.map((email) => create(shared, admin, { canEdit: false, email })),
    );
    expect(responses.map((response) => response.status)).toEqual(addresses.map(() => 201));
    for (const address of addresses) await waitForMail(address);
  });

  it('limits mails to one address to 5 an hour, creating and renewing together', async () => {
    const address = invitee('limit');
    const statuses: number[] = [];
    let id = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      const response = await create(shared, admin, { canEdit: false, email: address });
      statuses.push(response.status);
      id = (response.body as InvitationBody).id;
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      statuses.push((await renew(shared, id, admin)).status);
    }
    expect(statuses).toEqual([201, 201, 201, 200, 200, 429]);
    await waitForMails(address, 5);
    expect(await mailsTo(address)).toHaveLength(5);
    // A link invitation is not limited per recipient.
    expect((await create(shared, admin, { canEdit: false })).status).toBe(201);
  });

  it('limits invitation mails of the whole instance to 50 an hour', async () => {
    const admins = [admin];
    const households = [shared];
    for (const name of ['cap-a', 'cap-b']) {
      const other = await seedUser(app, { email: invitee(name) });
      session[other.id] = await signIn(server, other);
      admins.push(other);
      households.push(await seedHousehold(app, { members: [{ userId: other.id, role: 'admin' }] }));
    }
    const statuses: number[] = [];
    for (let index = 0; index < 51; index++) {
      const sender = index % 3;
      const response = await create(households[sender]!, admins[sender]!, {
        canEdit: false,
        email: invitee('cap'),
      });
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 50)).toEqual(Array.from({ length: 50 }, () => 201));
    expect(statuses[50]).toBe(429);
    const [count] = (await dataSource.query(
      `SELECT count(*)::int AS total FROM household_invitation WHERE household_id = ANY($1)`,
      [households],
    )) as { total: number }[];
    expect(count?.total).toBe(50);
    // Link invitations send no mail and are not limited by it.
    expect((await create(shared, admin, { canEdit: false })).status).toBe(201);
  });
});

describe('household invitations by e-mail when delivery fails', () => {
  let app: NestExpressApplication;
  let server: App;
  let dataSource: DataSource;
  let admin: SeededUser;
  let token: BrowserSession;
  let shared: string;

  beforeAll(async () => {
    // Mailpit offers no STARTTLS, so every delivery fails.
    const config = testConfig(await createTestDatabase(), {
      smtp: mailpitSmtp({ tlsMode: 'starttls' }),
    });
    app = await createTestApp(config);
    server = app.getHttpServer() as App;
    dataSource = app.get(DataSource);
    admin = await seedUser(app, { email: 'hh-fail-admin@example.test' });
    token = await signIn(server, admin);
    shared = await seedHousehold(app, { members: [{ userId: admin.id, role: 'admin' }] });
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 503 MAIL_DELIVERY_FAILED, keeps no invitation and logs no address', async () => {
    let response: request.Response | undefined;
    const logs = await captureLogs(async () => {
      response = await request(server)
        .post(`/api/households/${shared}/invitations`)
        .set(withSession(token))
        .send({ canEdit: false, email: 'hh-fail-invitee@example.test' });
    });
    expect(response?.status).toBe(503);
    expect(response?.body).toMatchObject({ code: ErrorCode.MAIL_DELIVERY_FAILED });
    expect(JSON.stringify(response?.body)).not.toContain('STARTTLS');
    expect(
      await dataSource.query('SELECT 1 FROM household_invitation WHERE household_id = $1', [
        shared,
      ]),
    ).toHaveLength(0);
    const [created] = await auditEvents(app, 'invitation.household.created');
    expect(await auditEvents(app, 'invitation.household.mailFailed')).toEqual([
      {
        actor_user_id: admin.id,
        household_id: shared,
        target_type: 'household_invitation',
        target_id: created?.target_id,
        meta: { renewal: false, reverted: true },
      },
    ]);
    expect(logs).toContain('Mail delivery failed');
    expect(logs).not.toContain('hh-fail-invitee');
  });

  it('keeps the old link working when renewing fails', async () => {
    const id = randomUUID();
    const oldHash = Buffer.alloc(32, 7);
    const oldExpiry = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    await dataSource.query(
      `INSERT INTO household_invitation
         (id, household_id, email, via, token_hash, can_edit, created_by, created_at, expires_at)
       VALUES ($1, $2, 'hh-fail-renew@example.test', 'email', $3, false, $4, now(), $5)`,
      [id, shared, oldHash, admin.id, oldExpiry],
    );
    const response = await request(server)
      .post(`/api/households/${shared}/invitations/${id}/renew`)
      .set(withSession(token))
      .send();
    expect(response.status).toBe(503);
    const [row] = (await dataSource.query(
      'SELECT token_hash, expires_at FROM household_invitation WHERE id = $1',
      [id],
    )) as { token_hash: Buffer; expires_at: Date }[];
    expect(row?.token_hash.equals(oldHash)).toBe(true);
    expect(row?.expires_at).toEqual(oldExpiry);
    expect(await auditEvents(app, 'invitation.household.mailFailed')).toContainEqual(
      expect.objectContaining({ target_id: id, meta: { renewal: true, reverted: true } }),
    );
  });

  it.each([
    ['is still an admin: theirs again', 'admin', false, true],
    ['is an admin no longer: stays with the one who renewed it', 'member', false, false],
    ['is deactivated: stays with the one who renewed it', 'admin', true, false],
  ])('gives the old link back when the first sender %s', async (_, role, gone, returned) => {
    const sender = await seedUser(app, { email: `hh-first-${role}-${gone}@example.test` });
    const hid = await seedHousehold(app, {
      members: [
        { userId: admin.id, role: 'admin' },
        { userId: sender.id, role: 'admin' },
      ],
    });
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO household_invitation
         (id, household_id, email, via, token_hash, can_edit, created_by, created_at, expires_at)
       VALUES ($1, $2, 'hh-first@example.test', 'email', sha256($3), false, $4, now(),
               now() + interval '2 days')`,
      [id, hid, Buffer.from(id), sender.id],
    );
    await dataSource.query(
      'UPDATE household_member SET role = $3 WHERE household_id = $1 AND user_id = $2',
      [hid, sender.id, role],
    );
    await setDeactivated(dataSource, sender.id, gone);
    const response = await request(server)
      .post(`/api/households/${hid}/invitations/${id}/renew`)
      .set(withSession(token))
      .send();
    expect(response.status).toBe(503);
    expect(
      await dataSource.query(
        'SELECT created_by, token_hash = sha256($2) AS old_link FROM household_invitation WHERE id = $1',
        [id, Buffer.from(id)],
      ),
    ).toEqual([{ created_by: returned ? sender.id : admin.id, old_link: true }]);
  });
});

describe('household invitations by e-mail without SMTP', () => {
  it('refuses to renew an e-mail invitation: it cannot be mailed', async () => {
    const app = await createTestApp(testConfig(await createTestDatabase()));
    try {
      const server = app.getHttpServer() as App;
      const admin = await seedUser(app, { email: 'hh-nomail-admin@example.test' });
      const shared = await seedHousehold(app, { members: [{ userId: admin.id, role: 'admin' }] });
      const id = randomUUID();
      // Created while SMTP was configured; the self-hoster removed it since.
      await app.get(DataSource).query(
        `INSERT INTO household_invitation
           (id, household_id, email, via, token_hash, can_edit, created_by, created_at, expires_at)
         VALUES ($1, $2, 'hh-nomail@example.test', 'email', $3, false, $4, now(),
                 now() + interval '7 days')`,
        [id, shared, Buffer.alloc(32, 9), admin.id],
      );
      const session = withSession(await signIn(server, admin));
      const response = await request(server)
        .post(`/api/households/${shared}/invitations/${id}/renew`)
        .set(session)
        .send();
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        code: ErrorCode.VALIDATION_FAILED,
        errors: { email: { code: 'MAIL_DISABLED' } },
      });
      // A revoked one stays closed (409) whether or not it could be mailed.
      await app
        .get(DataSource)
        .query('UPDATE household_invitation SET revoked_at = now() WHERE id = $1', [id]);
      const closed = await request(server)
        .post(`/api/households/${shared}/invitations/${id}/renew`)
        .set(session)
        .send();
      expect(closed.status).toBe(409);
      expect(closed.body).toMatchObject({ code: ErrorCode.INVITATION_INVALID });
    } finally {
      await app.close();
    }
  });
});
