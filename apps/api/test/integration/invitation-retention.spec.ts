import type { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AccountRemoval } from '../../src/account/account-removal.service.js';
import { SecurityCleanup } from '../../src/auth/session/security-cleanup.js';
import { uuidv7 } from '../../src/common/uuid.js';
import { HouseholdInvitationsService } from '../../src/households/household-invitations.service.js';
import {
  type SeededUser,
  TestClock,
  createTestApp,
  createTestDatabase,
  seedHousehold,
  seedUser,
  testConfig,
} from './support.js';

const DAY = 24 * 60 * 60 * 1000;
const tables = ['household_invitation', 'app_invitation'] as const;
type Table = (typeof tables)[number];

interface Times {
  /** Days from now; negative is in the past. */
  expires?: number;
  accepted?: number;
  revoked?: number;
  email?: string;
  acceptedBy?: string;
}

/** Finished invitations hold addresses and are deleted 30 days after they ended. */
describe.each(tables)('the retention of %s', (table: Table) => {
  const clock = new TestClock(new Date('2026-12-15T09:00:00.000Z'));
  let app: NestExpressApplication;
  let dataSource: DataSource;
  let admin: SeededUser;
  let user: SeededUser;
  let shared: string;
  let counter = 0;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    dataSource = app.get(DataSource);
    admin = await seedUser(app, { email: 'admin@example.org' });
    shared = await seedHousehold(app, { members: [{ userId: admin.id, role: 'admin' }] });
  });

  beforeEach(async () => {
    counter += 1;
    user = await seedUser(app, { email: `invited-${counter}@example.org` });
    await dataSource.query(`DELETE FROM ${table}`);
  });

  afterAll(async () => {
    await app.close();
  });

  const seed = async (times: Times): Promise<string> => {
    const id = uuidv7(clock.now());
    const at = (days: number | undefined) =>
      days === undefined ? null : new Date(clock.now().getTime() + days * DAY);
    const household = table === 'household_invitation';
    const email = times.email ?? 'somebody@example.org';
    await dataSource.query(
      `INSERT INTO ${table} (id, email, token_hash, created_by, created_at, expires_at, accepted_at,
                             revoked_at, accepted_by${household ? ', household_id, via, can_edit' : ''})
       VALUES ($1, $2, sha256($3), $4, $5, $6, $7, $8, $9${household ? `, '${shared}', 'email', false` : ''})`,
      [
        id,
        email,
        Buffer.from(id),
        admin.id,
        at(-100),
        at(times.expires ?? 7),
        at(times.accepted),
        at(times.revoked),
        times.acceptedBy ?? null,
      ],
    );
    return id;
  };
  const remaining = async () =>
    ((await dataSource.query(`SELECT id FROM ${table}`)) as { id: string }[])
      .map(({ id }) => id)
      .sort();

  it('ends 30 days after an invitation was accepted or revoked, or expired', async () => {
    const ended: Times[] = [
      { expires: -30 },
      { expires: -24, accepted: -30 },
      { expires: -24, revoked: -30 },
      // Revoked after it had expired: it ended when it expired.
      { expires: -30, revoked: -1 },
    ];
    for (const times of ended) await seed(times);
    const kept = [
      await seed({}),
      await seed({ expires: -29.9 }),
      await seed({ expires: -23, accepted: -29.9 }),
      await seed({ expires: -23, revoked: -29.9 }),
    ];
    await app.get(SecurityCleanup).run();
    expect(await remaining()).toEqual(kept.sort());
  });

  it('passes over an invitation that is being changed, instead of waiting for it', async () => {
    const busy = await seed({ expires: -31 });
    await seed({ expires: -31 });
    const runner = dataSource.createQueryRunner();
    await runner.connect();
    try {
      await runner.startTransaction();
      await runner.query(`SELECT 1 FROM ${table} WHERE id = $1 FOR UPDATE`, [busy]);
      await app.get(SecurityCleanup).run();
      expect(await remaining()).toEqual([busy]);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
    await app.get(SecurityCleanup).run();
    expect(await remaining()).toEqual([]);
  });

  it('ends at once for the finished ones of a deleted account', async () => {
    const own = { email: user.email.toUpperCase() };
    await seed({ ...own, accepted: -1, acceptedBy: user.id });
    await seed({ ...own, revoked: -1 });
    await seed({ ...own, expires: -1 });
    await seed({ accepted: -1, acceptedBy: user.id });
    const open = await seed(own);
    const others = await seed({ expires: -1 });

    await app.get(AccountRemoval).remove(user.id, '192.0.2.1', async () => null);
    // Somebody else sent it, and it can still be used to sign up again.
    expect(await remaining()).toEqual([open, others].sort());

    clock.advance(36 * DAY);
    await app.get(SecurityCleanup).run();
    expect(await remaining()).toEqual([open]);
    clock.advance(DAY);
    await app.get(SecurityCleanup).run();
    expect(await remaining()).toEqual([]);
  });
});

describe('the list of invitations', () => {
  it('works after old ones were deleted, and one that expired recently can be renewed', async () => {
    const clock = new TestClock(new Date('2026-12-15T09:00:00.000Z'));
    const app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    try {
      const admin = await seedUser(app, { email: 'list@example.org' });
      const hid = await seedHousehold(app, { members: [{ userId: admin.id, role: 'admin' }] });
      const service = app.get(HouseholdInvitationsService);
      const old = await service.create(hid, admin.id, { canEdit: false });
      clock.advance(20 * DAY);
      const recent = await service.create(hid, admin.id, { canEdit: false });
      clock.advance(17 * DAY);
      await app.get(SecurityCleanup).run();
      const list = await service.list(hid, 1, 100);
      expect(list).toMatchObject({ total: 1, items: [{ id: recent.id, status: 'expired' }] });
      await expect(service.renew(hid, old.id, admin.id)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      const renewed = await service.renew(hid, recent.id, admin.id);
      expect(renewed.invitation.status).toBe('pending');
    } finally {
      await app.close();
    }
  });
});
