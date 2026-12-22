import { randomUUID } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AccountRemoval } from '../../src/account/account-removal.service.js';
import { PasswordResetLinks } from '../../src/auth/password/password-reset-links.js';
import { HouseholdInvitationsService } from '../../src/households/household-invitations.service.js';
import { HouseholdsService } from '../../src/households/households.service.js';
import { type RowLock, householdLock, whileLocked } from './locks.js';
import { enrolAuthenticator } from './mfa-support.js';
import { png } from '../images.js';
import {
  type SeededUser,
  TestClock,
  auditEvents,
  createAppInvitation,
  createTestApp,
  createTestDatabase,
  makeAdministrator,
  publicTables,
  seedAccount,
  seedBooking,
  seedGoal,
  seedHousehold,
  seedRate,
  seedUser,
  signIn,
  testConfig,
} from './support.js';

const SETTINGS_LOCK: RowLock = ['SELECT 1 FROM instance_settings WHERE id = 1 FOR UPDATE', []];

/** Deleting a user with everything that is theirs (B26). The proof of identity comes before it. */
describe('removing an account', () => {
  const clock = new TestClock();
  let app: NestExpressApplication;
  let dataSource: DataSource;
  let removal: AccountRemoval;
  let user: SeededUser;
  let other: SeededUser;
  let third: SeededUser;
  let counter = 0;

  beforeAll(async () => {
    app = await createTestApp(testConfig(await createTestDatabase()), [], { clock });
    dataSource = app.get(DataSource);
    removal = app.get(AccountRemoval);
  });

  beforeEach(async () => {
    counter += 1;
    const seed = (who: string) =>
      seedUser(app, { email: `${who}-${counter}@example.org`, name: `Name ${who}-${counter}` });
    [user, other, third] = [await seed('goes'), await seed('other'), await seed('third')];
    await dataSource.query('DELETE FROM audit_event');
  });

  afterAll(async () => {
    await app.close();
  });

  const remove = ({ id }: SeededUser = user) => removal.remove(id, '192.0.2.1', async () => null);
  const exists = async (table: 'app_user' | 'household', id: string) =>
    ((await dataSource.query(`SELECT 1 FROM ${table} WHERE id = $1`, [id])) as unknown[]).length ===
    1;
  /** Who is in the household, in joining order. */
  const members = async (householdId: string) =>
    (
      (await dataSource.query(
        `SELECT user_id, role FROM household_member WHERE household_id = $1
          ORDER BY joined_at, user_id`,
        [householdId],
      )) as { user_id: string; role: string }[]
    ).map((row) => [row.user_id, row.role]);
  const invite = async (householdId: string, by: SeededUser) =>
    (await app.get(HouseholdInvitationsService).create(householdId, by.id, { canEdit: true }))
      .token;

  /** Every table with a row that contains `text` in any column. */
  const tablesWith = async (text: string) => {
    const found: string[] = [];
    for (const table of await publicTables(dataSource)) {
      const rows = (await dataSource.query(
        `SELECT 1 FROM "${table}" t WHERE strpos(t::text, $1) > 0 LIMIT 1`,
        [text],
      )) as unknown[];
      if (rows.length > 0) found.push(table);
    }
    return found;
  };

  it('leaves nothing of the user but their id in the audit log', async () => {
    const server = app.getHttpServer() as App;
    const shared = await seedHousehold(app, {
      members: [
        { userId: other.id, role: 'admin' },
        { userId: user.id, role: 'admin' },
      ],
    });
    // Created by the user, who left it since.
    const former = await seedHousehold(app, { members: [{ userId: user.id, role: 'admin' }] });
    await dataSource.query('UPDATE household_member SET user_id = $2 WHERE household_id = $1', [
      former,
      other.id,
    ]);
    const privateAccount = await seedAccount(app, user.householdId, { ownerId: user.id });
    const sharedAccount = await seedAccount(app, shared, { ownerId: user.id, balanceCents: 4200 });
    const privateGoal = await seedGoal(app, user.householdId, privateAccount, {
      createdBy: user.id,
    });
    const sharedGoal = await seedGoal(app, shared, sharedAccount, {
      name: 'Urlaub',
      createdBy: user.id,
    });
    const privateBooking = await seedBooking(app, user.householdId, privateGoal, {
      createdBy: user.id,
    });
    const sharedBooking = await seedBooking(app, shared, sharedGoal, {
      amountCents: 700,
      createdBy: user.id,
    });
    const privateRate = await seedRate(app, user.householdId, privateGoal, { createdBy: user.id });
    const sharedRate = await seedRate(app, shared, sharedGoal, { createdBy: user.id });
    for (const [householdId, goalId] of [
      [user.householdId, privateGoal],
      [shared, sharedGoal],
    ] as const) {
      await dataSource.query(
        `INSERT INTO notification (id, user_id, household_id, kind, subject_id, about_date, params,
                                   target, created_at)
         VALUES (gen_random_uuid(), $1, $2, 'goalReached', $3, '2026-12-14', '{}', $4, now())`,
        [user.id, householdId, goalId, { goalId }],
      );
    }
    // What the administrator did with the account; it belongs to no household.
    await dataSource.query(
      `INSERT INTO notification (id, user_id, household_id, kind, subject_id, about_date, params,
                                 target, created_at)
       VALUES (gen_random_uuid(), $1, NULL, 'admin', gen_random_uuid(), '2026-12-14',
               '{"event":"secondFactorReset"}', '{}', now())`,
      [user.id],
    );
    // The tax exemption data the user manages, in the private household only (ADR 0027).
    const [ownPerson, child, holder] = [randomUUID(), randomUUID(), randomUUID()];
    await dataSource.query(
      `INSERT INTO person (id, household_id, user_id, display_name, created_by, created_at)
       VALUES ($1, $3, $4, NULL, $4, now()), ($2, $3, NULL, 'Kind', $4, now())`,
      [ownPerson, child, user.householdId, user.id],
    );
    await dataSource.query(
      `INSERT INTO exemption_holder (id, household_id, person_id, partner_person_id, created_by,
                                     created_at)
       VALUES ($1, $2, $3, $4, $5, now())`,
      [holder, user.householdId, ownPerson, child, user.id],
    );
    const [year, order, usage] = [randomUUID(), randomUUID(), randomUUID()];
    await dataSource.transaction(async (manager) => {
      await manager.query(
        `INSERT INTO exemption_year (id, household_id, holder_id, tax_year, created_at)
         VALUES ($1, $2, $3, 2026, now())`,
        [year, user.householdId, holder],
      );
      await manager.query(
        `INSERT INTO exemption_year_person (household_id, exemption_year_id, person_id, tax_year)
         VALUES ($1, $2, $3, 2026), ($1, $2, $4, 2026)`,
        [user.householdId, year, ownPerson, child],
      );
    });
    await dataSource.query(
      `INSERT INTO exemption_order (id, household_id, exemption_year_id, bank_key, amount_cents,
                                    created_at)
       VALUES ($1, $2, $3, 'ing', 100000, now())`,
      [order, user.householdId, year],
    );
    await dataSource.query(
      `INSERT INTO exemption_usage (id, household_id, order_id, amount_cents, usage_date,
                                    account_id, created_by, created_at)
       VALUES ($1, $2, $3, 2500, '2026-03-31', $4, $5, now())`,
      [usage, user.householdId, order, privateAccount, user.id],
    );
    await dataSource.query(
      `INSERT INTO exemption_share (household_id, holder_id, shared_by, created_at)
       VALUES ($1, $2, $3, now())`,
      [shared, holder, user.id],
    );
    await dataSource.query(
      `INSERT INTO bank_logo (household_id, bank_key, image, version, uploaded_by, uploaded_at)
       SELECT h, 'ing', $2, gen_random_uuid(), $3, now() FROM unnest($1::uuid[]) h`,
      [[shared, former, user.householdId], await png(128, 128), user.id],
    );
    await signIn(server, user, '192.0.2.10');
    await enrolAuthenticator(app, clock, user);
    // This sign-in waits for a code.
    await signIn(server, user, '192.0.2.11');
    await app.get(PasswordResetLinks).create({ userId: user.id, origin: 'cli' });
    await invite(shared, user);
    const { id: appInvitation } = await createAppInvitation(app);
    await dataSource.query(
      `UPDATE app_invitation
          SET note = $3, created_by = $2, accepted_by = $2, accepted_at = now() WHERE id = $1`,
      [appInvitation, user.id, `Name goes-${counter}`],
    );
    expect(await tablesWith(user.id)).toEqual(
      expect.arrayContaining([
        'account',
        'app_invitation',
        'bank_logo',
        'booking',
        'exemption_holder',
        'exemption_share',
        'exemption_usage',
        'goal',
        'household',
        'household_invitation',
        'household_member',
        'notification',
        'password_reset_token',
        'person',
        'rate',
        'user_preferences',
        'user_recovery_code',
        'user_session',
        'user_totp',
      ]),
    );

    expect(await remove()).toBeNull();

    expect(await tablesWith(user.id)).toEqual(['audit_event']);
    expect(await tablesWith(user.email)).toEqual([]);
    expect(await tablesWith(`Name goes-${counter}`)).toEqual([]);
    expect(await tablesWith(privateAccount)).toEqual([]);
    expect(await tablesWith(privateGoal)).toEqual([]);
    expect(await tablesWith(privateBooking)).toEqual([]);
    expect(await tablesWith(privateRate)).toEqual([]);
    expect(await tablesWith(child)).toEqual([]);
    expect(await tablesWith(holder)).toEqual([]);
    expect(await tablesWith(order)).toEqual([]);
    expect(await tablesWith(usage)).toEqual([]);
    expect(await exists('household', user.householdId)).toBe(false);
    // What belongs to the shared household stays, without a name.
    expect(
      await dataSource.query(
        'SELECT owner_id, created_by, balance_cents::int AS balance FROM account WHERE id = $1',
        [sharedAccount],
      ),
    ).toEqual([{ owner_id: null, created_by: null, balance: 4200 }]);
    expect(
      await dataSource.query('SELECT name, account_id, created_by FROM goal WHERE id = $1', [
        sharedGoal,
      ]),
    ).toEqual([{ name: 'Urlaub', account_id: sharedAccount, created_by: null }]);
    expect(
      await dataSource.query(
        'SELECT goal_id, amount_cents::int AS amount, created_by FROM booking WHERE id = $1',
        [sharedBooking],
      ),
    ).toEqual([{ goal_id: sharedGoal, amount: 700, created_by: null }]);
    expect(
      await dataSource.query('SELECT goal_id, created_by FROM rate WHERE id = $1', [sharedRate]),
    ).toEqual([{ goal_id: sharedGoal, created_by: null }]);
    expect(
      await dataSource.query('SELECT uploaded_by FROM bank_logo WHERE household_id = ANY($1)', [
        [shared, former, user.householdId],
      ]),
    ).toEqual([{ uploaded_by: null }, { uploaded_by: null }]);
    expect(await members(shared)).toEqual([[other.id, 'admin']]);
    expect(await members(former)).toEqual([[other.id, 'admin']]);
    expect(await exists('household', other.householdId)).toBe(true);
    expect(
      await dataSource.query('SELECT 1 FROM audit_event WHERE actor_user_id = $1', [user.id]),
    ).toEqual([]);
  });

  // The test above sees only tables it puts a row into; this one sees every table there is.
  it('finds every column that refers to a user cleared or deleted by its foreign key', async () => {
    const rules = (await dataSource.query(
      `SELECT conrelid::regclass || '.' || a.attname AS column, confdeltype AS rule
         FROM pg_constraint c
         JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
        WHERE c.contype = 'f' AND c.confrelid = 'app_user'::regclass`,
    )) as { column: string; rule: string }[];
    expect(rules.map(({ column }) => column)).toContain('household_member.user_id');
    // c = ON DELETE CASCADE, n = ON DELETE SET NULL
    // Only the administrator cannot be deleted (a = no action, ADR 0030).
    expect(rules.filter(({ rule }) => rule !== 'c' && rule !== 'n')).toEqual([
      { column: 'instance_settings.admin_user_id', rule: 'a' },
    ]);

    // A column that is named like a reference to a user has that foreign key.
    const named = (await dataSource.query(
      `SELECT table_name || '.' || column_name AS column FROM information_schema.columns
        WHERE table_schema = 'public' AND data_type = 'uuid'
          AND (column_name LIKE '%user_id' OR column_name LIKE '%\\_by' OR column_name = 'owner_id')`,
    )) as { column: string }[];
    const referring = new Set(rules.map(({ column }) => column));
    expect(named.filter(({ column }) => !referring.has(column))).toEqual([]);
  });

  it('records the deletion without name and address', async () => {
    await remove();
    expect(await auditEvents(app, 'auth.account.deleted')).toEqual([
      {
        actor_user_id: null,
        household_id: null,
        target_type: 'app_user',
        target_id: user.id,
        meta: { ip: '192.0.2.1', endedSessions: 0 },
      },
    ]);
  });

  it('changes nothing when the check under the locks refuses', async () => {
    const hid = await seedHousehold(app, {
      members: [{ userId: user.id, role: 'admin' }, { userId: other.id }],
    });
    expect(await removal.remove(user.id, '192.0.2.1', async () => 'wrong_code')).toBe('wrong_code');
    expect(await exists('app_user', user.id)).toBe(true);
    expect(await members(hid)).toEqual([
      [user.id, 'admin'],
      [other.id, 'member'],
    ]);
    expect(await tablesWith('accountDeleted')).toEqual([]);
  });

  it('answers 401 for a user who is gone already', async () => {
    await remove();
    await expect(remove()).rejects.toMatchObject({ code: ErrorCode.UNAUTHENTICATED });
  });

  describe('the administrator', () => {
    const isAdministrator = { code: ErrorCode.LAST_INSTANCE_ADMIN };

    it('stays, everybody else can go', async () => {
      await makeAdministrator(dataSource, user.id);
      await expect(remove()).rejects.toMatchObject(isAdministrator);
      expect(await exists('app_user', user.id)).toBe(true);
      expect(await exists('household', user.householdId)).toBe(true);
      expect(await remove(other)).toBeNull();
    });

    it('is asked for again under the lock: the role may have moved meanwhile', async () => {
      await makeAdministrator(dataSource, user.id);
      const results = await whileLocked(
        dataSource,
        SETTINGS_LOCK,
        [user, other].map((who) => () => remove(who).catch((error: unknown) => error)),
        (runner) => runner.query('UPDATE instance_settings SET admin_user_id = $1', [other.id]),
      );
      expect(results).toEqual([null, expect.objectContaining(isAdministrator)]);
      expect(await exists('app_user', user.id)).toBe(false);
      expect(await exists('app_user', other.id)).toBe(true);
    });
  });

  describe('while the members of a shared household change', () => {
    it('hands over to a third member when both admins go at the same time', async () => {
      const hid = await seedHousehold(app, {
        members: [
          { userId: user.id, role: 'admin' },
          { userId: other.id, role: 'admin' },
          { userId: third.id },
        ],
      });
      await whileLocked(dataSource, householdLock(hid), [() => remove(user), () => remove(other)]);
      expect(await members(hid)).toEqual([[third.id, 'admin']]);
    });

    it('deletes the household when its only two members go at the same time', async () => {
      const hid = await seedHousehold(app, {
        members: [{ userId: user.id, role: 'admin' }, { userId: other.id }],
      });
      await whileLocked(dataSource, householdLock(hid), [() => remove(user), () => remove(other)]);
      expect(await exists('household', hid)).toBe(false);
    });

    it('leaves a household alone that the user was removed from meanwhile', async () => {
      const hid = await seedHousehold(app, {
        members: [{ userId: user.id, role: 'admin' }, { userId: other.id }],
      });
      await whileLocked(dataSource, householdLock(hid), [() => remove()], async (runner) => {
        await runner.query(
          'DELETE FROM household_member WHERE household_id = $1 AND user_id = $2',
          [hid, user.id],
        );
        await runner.query(
          `UPDATE household_member SET role = 'admin' WHERE household_id = $1 AND user_id = $2`,
          [hid, other.id],
        );
      });
      expect(await members(hid)).toEqual([[other.id, 'admin']]);
      expect(await auditEvents(app, 'household.member.left')).toEqual([]);
      expect(await exists('app_user', user.id)).toBe(false);
    });

    it('also ends a membership that began meanwhile, and a household created meanwhile', async () => {
      const hid = await seedHousehold(app, {
        members: [{ userId: other.id, role: 'admin' }, { userId: user.id }],
      });
      const joined = await seedHousehold(app, { members: [{ userId: third.id, role: 'admin' }] });
      const token = await invite(joined, third);
      let created = '';
      await whileLocked(dataSource, householdLock(hid), [() => remove()], async () => {
        await app.get(HouseholdInvitationsService).accept(user.id, token);
        created = (await app.get(HouseholdsService).create(user.id, 'Gerade eben')).id;
      });
      expect(await members(joined)).toEqual([[third.id, 'admin']]);
      expect(await exists('household', created)).toBe(false);
      expect(await tablesWith(user.id)).toEqual(['audit_event']);
      const left = await auditEvents(app, 'household.member.left');
      expect(left.map((event) => event.household_id).sort()).toEqual([hid, joined, created].sort());
    });
  });
});
