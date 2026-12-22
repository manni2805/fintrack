import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createDataSourceOptions,
  MIGRATIONS_TABLE,
} from '../../src/database/data-source-options.js';
import { assertSchemaUpToDate, runMigrationCommand } from '../../src/database/migrate.js';
import { migrations } from '../../src/database/migrations/index.js';
import { createTestDatabase, publicTables, undoThrough as undo } from './support.js';

describe('database migrations', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = new DataSource(createDataSourceOptions(await createTestDatabase()));
    await dataSource.initialize();
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  /** Reverts migrations, newest first, up to and including `name`. */
  const undoThrough = (name: string) => undo(dataSource, name);

  it('runs the baseline first, then the slices in order', () => {
    expect(migrations.map((migration) => migration.name)).toEqual([
      'Baseline1796688000000',
      'AuthFoundation1796742000000',
      'InvitationsAndResetTokens1796900000000',
      'HouseholdInvitations1797000000000',
      'ResetTokenPerOriginClass1797100000000',
      'SessionAuthMethod1797200000000',
      'AccountsWithoutPassword1797210000000',
      'PendingSignIn1797220000000',
      'SecondFactor1797230000000',
      'Accounts1797260000000',
      'Goals1797270000000',
      'Bookings1797280000000',
      'Rates1797290000000',
      'Notifications1797300000000',
      'HouseholdActivityNotifications1797310000000',
      'TaxExemption1797320000000',
      'ExemptionUsages1797330000000',
      'ExemptionShares1797340000000',
      'BankLogos1797350000000',
      'SingleAdministrator1797360000000',
      'UserAdministration1797370000000',
      'AdminNotifications1797380000000',
      'AppInvitationNote1797390000000',
      'JobRun1797400000000',
      'PushSubscriptions1797410000000',
      'HouseholdTimeZone1797450000000',
    ]);
  });

  it('reports pending migrations on an empty database', async () => {
    await expect(assertSchemaUpToDate(dataSource)).rejects.toThrow(
      'The database schema is not up to date: run the migrations first',
    );
  });

  it('runs every migration up, down to an empty schema and up again', async () => {
    const names = migrations.map((migration) => migration.name);

    const applied = await dataSource.runMigrations({ transaction: 'each' });
    expect(applied.map((migration) => migration.name)).toEqual(names);
    expect(await dataSource.showMigrations()).toBe(false);
    await expect(assertSchemaUpToDate(dataSource)).resolves.toBeUndefined();

    while ((await dataSource.query(`SELECT 1 FROM ${MIGRATIONS_TABLE}`)).length > 0) {
      await dataSource.undoLastMigration({ transaction: 'each' });
    }
    expect(await publicTables(dataSource)).toEqual([MIGRATIONS_TABLE]);
    expect(await dataSource.query(`SELECT * FROM ${MIGRATIONS_TABLE}`)).toEqual([]);
    expect(
      await dataSource.query(`SELECT extname FROM pg_extension WHERE extname = 'citext'`),
    ).toEqual([]);

    const reapplied = await dataSource.runMigrations({ transaction: 'each' });
    expect(reapplied.map((migration) => migration.name)).toEqual(names);

    // The tests below revert and run migrations on an instance that is set up.
    const [admin] = (await dataSource.query(
      `INSERT INTO app_user (id, email, name, password_hash, password_pepper_id, password_changed_at)
       VALUES (gen_random_uuid(), 'migration-admin@example.test', 'Max Mustermann', 'not-a-hash', 1, now())
       RETURNING id`,
    )) as { id: string }[];
    await dataSource.query(
      `INSERT INTO instance_settings (id, registration_mode, household_invite_signup, setup_completed_at, admin_user_id)
       VALUES (1, 'invite', false, now(), $1)`,
      [admin!.id],
    );
  });

  it('keeps the issued reset link over a mailed one when going back to one link per user', async () => {
    await dataSource.runMigrations({ transaction: 'each' });
    const [user] = (await dataSource.query(
      `INSERT INTO app_user (id, email, name, password_hash, password_pepper_id, password_changed_at, created_at)
       VALUES (gen_random_uuid(), 'migration-reset@example.test', 'Erika Musterfrau', 'not-a-hash', 1, now(), now())
       RETURNING id`,
    )) as { id: string }[];
    for (const [origin, byte] of [
      ['self', 1],
      ['cli', 2],
    ] as const) {
      await dataSource.query(
        `INSERT INTO password_reset_token (id, user_id, token_hash, origin, created_at, expires_at)
         VALUES (gen_random_uuid(), $1, $2, $3, now(), now() + interval '1 hour')`,
        [user!.id, Buffer.alloc(32, byte), origin],
      );
    }
    await undoThrough('ResetTokenPerOriginClass1797100000000');
    expect(
      await dataSource.query('SELECT origin FROM password_reset_token WHERE user_id = $1', [
        user!.id,
      ]),
    ).toEqual([{ origin: 'cli' }]);
    await dataSource.runMigrations({ transaction: 'each' });
  });

  it('marks existing signed-in sessions as started with the password, pre-sessions not', async () => {
    await dataSource.runMigrations({ transaction: 'each' });
    await undoThrough('SessionAuthMethod1797200000000');
    const [user] = (await dataSource.query(
      `INSERT INTO app_user (id, email, name, password_hash, password_pepper_id, password_changed_at)
       VALUES (gen_random_uuid(), 'migration-session@example.test', 'Erika Musterfrau', 'not-a-hash', 1, now())
       RETURNING id`,
    )) as { id: string }[];
    for (const [userId, byte] of [
      [user!.id, 11],
      [null, 12],
    ] as const) {
      await dataSource.query(
        `INSERT INTO user_session (id, public_id, user_id, token_hash, csrf_token_hash, created_at, last_seen_at, idle_expires_at, absolute_expires_at)
         VALUES (gen_random_uuid(), gen_random_uuid(), $1, $2, $2, now(), now(), now(), now())`,
        [userId, Buffer.alloc(32, byte)],
      );
    }
    await dataSource.runMigrations({ transaction: 'each' });
    expect(
      await dataSource.query(
        'SELECT user_id, auth_method, mfa_verified_at FROM user_session ORDER BY token_hash',
      ),
    ).toEqual([
      { user_id: user!.id, auth_method: 'password', mfa_verified_at: null },
      { user_id: null, auth_method: null, mfa_verified_at: null },
    ]);
  });

  it('reverts the second factor with data in its tables; signed-in sessions stay', async () => {
    await dataSource.runMigrations({ transaction: 'each' });
    await dataSource.query('DELETE FROM user_session');
    const [user] = (await dataSource.query(
      `INSERT INTO app_user (id, email, name, password_hash, password_pepper_id, password_changed_at)
       VALUES (gen_random_uuid(), 'migration-mfa@example.test', 'Erika Musterfrau', 'not-a-hash', 1, now())
       RETURNING id`,
    )) as { id: string }[];
    await dataSource.query(
      `INSERT INTO user_totp (user_id, secret, secret_pepper_id, created_at, confirmed_at, last_step)
       VALUES ($1, $2, 1, now(), now(), 1)`,
      [user!.id, Buffer.alloc(48, 1)],
    );
    await dataSource.query(
      `INSERT INTO user_recovery_code (id, user_id, code_hash, created_at)
       VALUES (gen_random_uuid(), $1, $2, now())`,
      [user!.id, Buffer.alloc(32, 1)],
    );
    for (const [userId, pendingUserId, byte] of [
      [user!.id, null, 21],
      [null, user!.id, 22],
      [null, null, 23],
    ] as const) {
      await dataSource.query(
        `INSERT INTO user_session (id, public_id, user_id, auth_method, mfa_verified_at, pending_user_id, pending_purpose,
                                   token_hash, csrf_token_hash, created_at, last_seen_at, idle_expires_at, absolute_expires_at)
         VALUES (gen_random_uuid(), gen_random_uuid(), $1::uuid,
                 CASE WHEN $1::uuid IS NULL THEN NULL ELSE 'password' END,
                 CASE WHEN $1::uuid IS NULL THEN NULL ELSE now() END,
                 $2::uuid, CASE WHEN $2::uuid IS NULL THEN NULL ELSE 'verify' END,
                 $3, $3, now(), now(), now(), now())`,
        [userId, pendingUserId, Buffer.alloc(32, byte)],
      );
    }
    await undoThrough('SessionAuthMethod1797200000000');
    // A pending sign-in would look like an anonymous pre-session afterwards, so it goes.
    expect(await dataSource.query('SELECT user_id FROM user_session ORDER BY token_hash')).toEqual([
      { user_id: user!.id },
      { user_id: null },
    ]);
    await dataSource.runMigrations({ transaction: 'each' });
    expect(await dataSource.query('SELECT 1 FROM user_totp')).toEqual([]);
  });

  it('puts existing goals into their first cycle and keeps their due dates when reverted', async () => {
    await dataSource.runMigrations({ transaction: 'each' });
    await undoThrough('Bookings1797280000000');
    const [household] = (await dataSource.query(
      `INSERT INTO household (id, name, is_private) VALUES (gen_random_uuid(), 'Wir zwei', false)
       RETURNING id`,
    )) as { id: string }[];
    const [account] = (await dataSource.query(
      `INSERT INTO account (id, household_id, name, type, balance_cents, balance_updated_at, created_at)
       VALUES (gen_random_uuid(), $1, 'Tagesgeld', 'savings', 0, now(), now()) RETURNING id`,
      [household!.id],
    )) as { id: string }[];
    for (const [name, dueDate] of [
      ['Auto', null],
      ['Urlaub', '2011-12-30'],
    ]) {
      await dataSource.query(
        `INSERT INTO goal (id, household_id, account_id, name, icon, target_cents, due_date, repeat_rule, created_at)
         VALUES (gen_random_uuid(), $1, $2, $3, 'target', 100, $4, '{"type": "yearly"}', now())`,
        [household!.id, account!.id, name, dueDate],
      );
    }
    await dataSource.runMigrations({ transaction: 'each' });
    expect(
      await dataSource.query(
        'SELECT name, due_date, due_anchor, cycle_no, due_chosen_cycle_no FROM goal ORDER BY name',
      ),
    ).toEqual([
      { name: 'Auto', due_date: null, due_anchor: null, cycle_no: 1, due_chosen_cycle_no: 1 },
      {
        name: 'Urlaub',
        due_date: '2011-12-30',
        due_anchor: '2011-12-30',
        cycle_no: 1,
        due_chosen_cycle_no: 1,
      },
    ]);
    await undoThrough('Bookings1797280000000');
    expect(await dataSource.query('SELECT name, due_date FROM goal ORDER BY name')).toEqual([
      { name: 'Auto', due_date: null },
      { name: 'Urlaub', due_date: '2011-12-30' },
    ]);
    await dataSource.runMigrations({ transaction: 'each' });
  });

  it('keeps the bookings of savings rates when reverted, as made by hand', async () => {
    await dataSource.runMigrations({ transaction: 'each' });
    const [household] = (await dataSource.query(
      `INSERT INTO household (id, name, is_private) VALUES (gen_random_uuid(), 'Wir zwei', false)
       RETURNING id`,
    )) as { id: string }[];
    const [account] = (await dataSource.query(
      `INSERT INTO account (id, household_id, name, type, balance_cents, balance_updated_at, created_at)
       VALUES (gen_random_uuid(), $1, 'Tagesgeld', 'savings', 0, now(), now()) RETURNING id`,
      [household!.id],
    )) as { id: string }[];
    const [goal] = (await dataSource.query(
      `INSERT INTO goal (id, household_id, account_id, name, icon, target_cents, repeat_rule, created_at)
       VALUES (gen_random_uuid(), $1, $2, 'Rate', 'target', 100, '{"type": "none"}', now())
       RETURNING id`,
      [household!.id, account!.id],
    )) as { id: string }[];
    const [rate] = (await dataSource.query(
      `INSERT INTO rate (id, household_id, goal_id, amount_cents, rhythm, start_date, end_rule, created_at)
       VALUES (gen_random_uuid(), $1, $2, 4500, '{"type": "monthly"}', '2026-12-15', '{"type": "never"}', now())
       RETURNING id`,
      [household!.id, goal!.id],
    )) as { id: string }[];
    await dataSource.query(
      `INSERT INTO booking (id, household_id, goal_id, cycle_no, type, amount_cents, booking_date, created_at, source, rate_id)
       VALUES (gen_random_uuid(), $1, $2, 1, 'in', 4500, '2026-12-15', now(), 'rate', $3)`,
      [household!.id, goal!.id, rate!.id],
    );
    await undoThrough('Rates1797290000000');
    expect(await publicTables(dataSource)).not.toContain('rate');
    expect(
      await dataSource.query('SELECT amount_cents::int AS amount FROM booking WHERE goal_id = $1', [
        goal!.id,
      ]),
    ).toEqual([{ amount: 4500 }]);
    await dataSource.runMigrations({ transaction: 'each' });
    expect(
      await dataSource.query('SELECT source, rate_id FROM booking WHERE goal_id = $1', [goal!.id]),
    ).toEqual([{ source: 'manual', rate_id: null }]);
  });

  it('gives every existing user an own person in the private household, and takes it back', async () => {
    await dataSource.runMigrations({ transaction: 'each' });
    await undoThrough('TaxExemption1797320000000');
    const [user] = (await dataSource.query(
      `INSERT INTO app_user (id, email, name, password_hash, password_pepper_id, password_changed_at, created_at)
       VALUES (gen_random_uuid(), 'migration-person@example.test', 'Erika Musterfrau', 'not-a-hash', 1, now(),
               '2026-03-01T08:00:00Z')
       RETURNING id`,
    )) as { id: string }[];
    const [own, shared] = (await dataSource.query(
      `INSERT INTO household (id, name, is_private)
       VALUES (gen_random_uuid(), NULL, true), (gen_random_uuid(), 'Wir zwei', false)
       RETURNING id`,
    )) as { id: string }[];
    for (const household of [own!, shared!]) {
      await dataSource.query(
        `INSERT INTO household_member (household_id, user_id, role, can_edit) VALUES ($1, $2, 'admin', true)`,
        [household.id, user!.id],
      );
    }
    await dataSource.runMigrations({ transaction: 'each' });
    expect(
      await dataSource.query(
        `SELECT household_id, display_name, created_by, created_at = '2026-03-01T08:00:00Z' AS at_sign_up,
                substring(id::text, 15, 1) AS version,
                substring(replace(id::text, '-', ''), 1, 12) = lpad(to_hex(
                  (extract(epoch FROM timestamptz '2026-03-01T08:00:00Z') * 1000)::bigint), 12, '0') AS timed
           FROM person WHERE user_id = $1`,
        [user!.id],
      ),
    ).toEqual([
      {
        household_id: own!.id,
        display_name: null,
        created_by: user!.id,
        at_sign_up: true,
        version: '7',
        timed: true,
      },
    ]);
    await undoThrough('TaxExemption1797320000000');
    expect(await publicTables(dataSource)).not.toContain('person');
    await dataSource.runMigrations({ transaction: 'each' });
  });

  it('takes the exemption80 notifications back with the usages and keeps the others', async () => {
    await dataSource.runMigrations({ transaction: 'each' });
    const [user] = (await dataSource.query(
      `INSERT INTO app_user (id, email, name, password_hash, password_pepper_id, password_changed_at)
       VALUES (gen_random_uuid(), 'migration-usage@example.test', 'Erika Musterfrau', 'not-a-hash', 1, now())
       RETURNING id`,
    )) as { id: string }[];
    const [household] = (await dataSource.query(
      `INSERT INTO household (id, name, is_private) VALUES (gen_random_uuid(), NULL, true) RETURNING id`,
    )) as { id: string }[];
    await dataSource.query(
      `INSERT INTO household_member (household_id, user_id, role, can_edit) VALUES ($1, $2, 'admin', true)`,
      [household!.id, user!.id],
    );
    for (const kind of ['exemption80', 'goalReached']) {
      await dataSource.query(
        `INSERT INTO notification (id, user_id, household_id, kind, subject_id, about_date, params,
                                   target, created_at)
         VALUES (gen_random_uuid(), $1, $2, $3, gen_random_uuid(), '2026-12-14', '{}', '{}', now())`,
        [user!.id, household!.id, kind],
      );
    }
    await undoThrough('ExemptionUsages1797330000000');
    expect(await publicTables(dataSource)).not.toContain('exemption_usage');
    expect(
      await dataSource.query('SELECT kind FROM notification WHERE user_id = $1', [user!.id]),
    ).toEqual([{ kind: 'goalReached' }]);
    await dataSource.runMigrations({ transaction: 'each' });
  });

  it('never synchronizes the schema from entities', () => {
    expect(dataSource.options.synchronize).toBe(false);
    expect(dataSource.options.migrationsRun).toBe(false);
  });
});

describe('migration command', () => {
  it('runs, shows and reverts migrations and prints only their names', async () => {
    const database = await createTestDatabase();
    const lines: string[] = [];
    const print = (line: string) => lines.push(line);

    await runMigrationCommand('run', database, print);
    await runMigrationCommand('show', database, print);
    await runMigrationCommand('revert', database, print);

    expect(lines).toEqual([
      'Applied migration Baseline1796688000000',
      'Applied migration AuthFoundation1796742000000',
      'Applied migration InvitationsAndResetTokens1796900000000',
      'Applied migration HouseholdInvitations1797000000000',
      'Applied migration ResetTokenPerOriginClass1797100000000',
      'Applied migration SessionAuthMethod1797200000000',
      'Applied migration AccountsWithoutPassword1797210000000',
      'Applied migration PendingSignIn1797220000000',
      'Applied migration SecondFactor1797230000000',
      'Applied migration Accounts1797260000000',
      'Applied migration Goals1797270000000',
      'Applied migration Bookings1797280000000',
      'Applied migration Rates1797290000000',
      'Applied migration Notifications1797300000000',
      'Applied migration HouseholdActivityNotifications1797310000000',
      'Applied migration TaxExemption1797320000000',
      'Applied migration ExemptionUsages1797330000000',
      'Applied migration ExemptionShares1797340000000',
      'Applied migration BankLogos1797350000000',
      'Applied migration SingleAdministrator1797360000000',
      'Applied migration UserAdministration1797370000000',
      'Applied migration AdminNotifications1797380000000',
      'Applied migration AppInvitationNote1797390000000',
      'Applied migration JobRun1797400000000',
      'Applied migration PushSubscriptions1797410000000',
      'Applied migration HouseholdTimeZone1797450000000',
      'Database schema is up to date (26 migrations applied)',
      'Reverted migration HouseholdTimeZone1797450000000',
    ]);
    expect(lines.join('\n')).not.toContain(database.password);
  });
});
