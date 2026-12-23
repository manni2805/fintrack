import { randomBytes, randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { createTestDatabase } from './support.js';

/**
 * The tables of the authentication slice (data model: Instance, Identity and sessions,
 * audit_event, rate_limit_counter, household, household_member): columns, constraints and the
 * rules the database enforces itself.
 */
describe('authentication schema', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = new DataSource(createDataSourceOptions(await createTestDatabase()));
    await dataSource.initialize();
    await dataSource.runMigrations({ transaction: 'each' });
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  /** `column type nullability` per column of a table, in column order. */
  async function columns(table: string): Promise<string[]> {
    const rows: { column_name: string; data_type: string; is_nullable: string }[] =
      await dataSource.query(
        `SELECT column_name, CASE WHEN data_type = 'USER-DEFINED' THEN udt_name ELSE data_type END AS data_type, is_nullable
           FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1
          ORDER BY ordinal_position`,
        [table],
      );
    return rows.map(
      (row) => `${row.column_name} ${row.data_type}${row.is_nullable === 'YES' ? ' null' : ''}`,
    );
  }

  /** Names of the constraints (pk, fk, uq, ck) and indexes of a table, sorted. */
  async function constraintNames(table: string): Promise<string[]> {
    const rows: { name: string }[] = await dataSource.query(
      `SELECT conname AS name FROM pg_constraint WHERE conrelid = $1::regclass AND contype <> 'n'
       UNION SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = $2
       ORDER BY name`,
      [table, table],
    );
    return rows.map((row) => row.name);
  }

  const insertUser = async (email: string, overrides: Record<string, unknown> = {}) => {
    const id = randomUUID();
    const values = {
      name: 'Erika Musterfrau',
      password_hash: '$argon2id$v=19$m=65536,t=3,p=1$c2FsdA$aGFzaA',
      password_pepper_id: 1,
      ...overrides,
    };
    await dataSource.query(
      `INSERT INTO app_user (id, name, email, password_hash, password_pepper_id, password_changed_at)
       VALUES ($1, $2, $3, $4, $5, now())`,
      [id, values.name, email, values.password_hash, values.password_pepper_id],
    );
    return id;
  };

  it('creates the tables of the authentication and household slices, of the accounts, the savings goals, their bookings, savings rates, notifications and the tax exemption with its usages and shares, the bank logos and the runs of the jobs, and nothing for later slices', async () => {
    const rows: { table_name: string }[] = await dataSource.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`,
    );
    expect(rows.map((row) => row.table_name)).toEqual([
      'account',
      'app_invitation',
      'app_user',
      'audit_event',
      'bank_logo',
      'booking',
      'exemption_allowance',
      'exemption_holder',
      'exemption_order',
      'exemption_share',
      'exemption_usage',
      'exemption_year',
      'exemption_year_person',
      'goal',
      'goal_cycle',
      'household',
      'household_invitation',
      'household_member',
      'instance_settings',
      'job_run',
      'notification',
      'password_reset_token',
      'person',
      'push_subscription',
      'rate',
      'rate_limit_counter',
      'typeorm_migrations',
      'user_preferences',
      'user_recovery_code',
      'user_session',
      'user_totp',
    ]);
  });

  it('defines instance_settings as a single row', async () => {
    expect(await columns('instance_settings')).toEqual([
      'id smallint',
      'registration_mode text',
      'setup_completed_at timestamp with time zone null',
      'household_invite_signup boolean',
      'updated_at timestamp with time zone',
      'updated_by uuid null',
      'admin_user_id uuid null',
    ]);
    expect(await constraintNames('instance_settings')).toEqual([
      'ck_instance_settings_registration_mode',
      'ck_instance_settings_setup_has_admin',
      'ck_instance_settings_single_row',
      'fk_instance_settings_admin_user_id',
      'fk_instance_settings_updated_by',
      'pk_instance_settings',
    ]);
    await expect(
      dataSource.query(
        `INSERT INTO instance_settings (id, registration_mode, household_invite_signup) VALUES (2, 'open', false)`,
      ),
    ).rejects.toThrow(/ck_instance_settings_single_row/);
    await expect(
      dataSource.query(
        `INSERT INTO instance_settings (id, registration_mode, household_invite_signup) VALUES (1, 'everyone', false)`,
      ),
    ).rejects.toThrow(/ck_instance_settings_registration_mode/);
  });

  it('defines app_user with a case-insensitive unique e-mail', async () => {
    expect(await columns('app_user')).toEqual([
      'id uuid',
      'name text',
      'username citext null',
      'email citext',
      'email_verified_at timestamp with time zone null',
      'password_hash text null',
      'password_pepper_id smallint null',
      'password_changed_at timestamp with time zone null',
      'photo bytea null',
      'created_at timestamp with time zone',
      'deactivated_at timestamp with time zone null',
      'last_sign_in_at timestamp with time zone null',
    ]);
    expect(await constraintNames('app_user')).toEqual([
      'ck_app_user_name_not_blank',
      'ck_app_user_password_complete',
      'ck_app_user_password_pepper_id',
      'ck_app_user_username_format',
      'pk_app_user',
      'uq_app_user_email',
      'uq_app_user_username',
    ]);
    await insertUser('erika@example.org');
    await expect(insertUser('ERIKA@Example.ORG')).rejects.toThrow(/uq_app_user_email/);
    await expect(insertUser('blank@example.org', { name: '   ' })).rejects.toThrow(
      /ck_app_user_name_not_blank/,
    );
    await expect(insertUser('pepper@example.org', { password_pepper_id: 0 })).rejects.toThrow(
      /ck_app_user_password_pepper_id/,
    );
  });

  it('defines user_session with hashed tokens and an optional user', async () => {
    expect(await columns('user_session')).toEqual([
      'id uuid',
      'public_id uuid',
      'user_id uuid null',
      'token_hash bytea',
      'csrf_token_hash bytea',
      'created_at timestamp with time zone',
      'last_seen_at timestamp with time zone',
      'idle_expires_at timestamp with time zone',
      'absolute_expires_at timestamp with time zone',
      'reauthenticated_at timestamp with time zone null',
      'user_agent text null',
      'auth_method text null',
      'mfa_verified_at timestamp with time zone null',
      'pending_user_id uuid null',
      'pending_purpose text null',
      'pending_attempts smallint',
    ]);
    expect(await constraintNames('user_session')).toEqual([
      'ck_user_session_auth_method',
      'ck_user_session_auth_method_with_user',
      'ck_user_session_csrf_token_hash_length',
      'ck_user_session_mfa_verified_with_user',
      'ck_user_session_pending_complete',
      'ck_user_session_pending_purpose',
      'ck_user_session_signed_in_or_pending',
      'ck_user_session_token_hash_length',
      'fk_user_session_pending_user_id',
      'fk_user_session_user_id',
      'ix_user_session_pending_user_id',
      'ix_user_session_user_id',
      'pk_user_session',
      'uq_user_session_public_id',
      'uq_user_session_token_hash',
    ]);
    await expect(
      dataSource.query(
        `INSERT INTO user_session (id, public_id, token_hash, csrf_token_hash, created_at, last_seen_at, idle_expires_at, absolute_expires_at)
         VALUES ($1, $2, '\\x00', $3, now(), now(), now(), now())`,
        [randomUUID(), randomUUID(), Buffer.alloc(32)],
      ),
    ).rejects.toThrow(/ck_user_session_token_hash_length/);
  });

  it('ties the sign-in method and the second factor to a signed-in session', async () => {
    const userId = await insertUser('session-method@example.org');
    const insert = (user: string | null, method: string | null, mfaVerifiedAt: Date | null) =>
      dataSource.query(
        `INSERT INTO user_session (id, public_id, user_id, token_hash, csrf_token_hash, created_at, last_seen_at, idle_expires_at, absolute_expires_at, auth_method, mfa_verified_at)
         VALUES ($1, $2, $3, $4, $5, now(), now(), now(), now(), $6, $7)`,
        [randomUUID(), randomUUID(), user, randomBytes(32), randomBytes(32), method, mfaVerifiedAt],
      );
    await expect(insert(userId, 'password', new Date())).resolves.toBeDefined();
    await expect(insert(null, null, null)).resolves.toBeDefined();
    await expect(insert(userId, 'carrier-pigeon', null)).rejects.toThrow(
      /ck_user_session_auth_method"/,
    );
    await expect(insert(userId, null, null)).rejects.toThrow(
      /ck_user_session_auth_method_with_user/,
    );
    await expect(insert(null, 'password', null)).rejects.toThrow(
      /ck_user_session_auth_method_with_user/,
    );
    await expect(insert(null, null, new Date())).rejects.toThrow(
      /ck_user_session_mfa_verified_with_user/,
    );
  });

  it('defines user_preferences with defaults and allowed values', async () => {
    expect(await columns('user_preferences')).toEqual([
      'user_id uuid',
      'active_household_id uuid null',
      'theme text',
      'accent text',
      'palette text',
      'language_code text null',
      'notifications jsonb',
      'page_views jsonb',
      'page_layouts jsonb',
      'updated_at timestamp with time zone',
    ]);
    expect(await constraintNames('user_preferences')).toEqual([
      'ck_user_preferences_accent',
      'ck_user_preferences_language_code',
      'ck_user_preferences_palette',
      'ck_user_preferences_theme',
      'fk_user_preferences_active_household_id',
      'fk_user_preferences_user_id',
      'pk_user_preferences',
    ]);
    const userId = await insertUser('prefs@example.org');
    await dataSource.query(`INSERT INTO user_preferences (user_id) VALUES ($1)`, [userId]);
    const [row] = await dataSource.query(
      `SELECT theme, accent, palette, language_code, notifications, page_views, page_layouts FROM user_preferences WHERE user_id = $1`,
      [userId],
    );
    expect(row).toEqual({
      theme: 'system',
      accent: 'petrol',
      palette: 'standard',
      language_code: null,
      notifications: {},
      page_views: {},
      page_layouts: {},
    });
    await expect(
      dataSource.query(`UPDATE user_preferences SET language_code = 'fr' WHERE user_id = $1`, [
        userId,
      ]),
    ).rejects.toThrow(/ck_user_preferences_language_code/);
  });

  it('defines household and household_member for the private household', async () => {
    expect(await columns('household')).toEqual([
      'id uuid',
      'name text null',
      'is_private boolean',
      'share_goals boolean',
      'share_rates boolean',
      'share_balances boolean',
      'share_exemption boolean',
      'created_by uuid null',
      'created_at timestamp with time zone',
      'time_zone text',
    ]);
    expect(await constraintNames('household')).toEqual([
      'ck_household_name_length',
      'ck_household_private_shares_everything',
      'ck_household_shared_has_name',
      'ck_household_time_zone_length',
      'fk_household_created_by',
      'pk_household',
    ]);
    expect(await columns('household_member')).toEqual([
      'household_id uuid',
      'user_id uuid',
      'role text',
      'can_edit boolean',
      'joined_at timestamp with time zone',
    ]);
    expect(await constraintNames('household_member')).toEqual([
      'ck_household_member_role',
      'fk_household_member_household_id',
      'fk_household_member_user_id',
      'ix_household_member_user_id',
      'pk_household_member',
    ]);
    await expect(
      dataSource.query(`INSERT INTO household (id, is_private) VALUES ($1, false)`, [randomUUID()]),
    ).rejects.toThrow(/ck_household_shared_has_name/);
    await expect(
      dataSource.query(
        `INSERT INTO household (id, name, is_private, share_goals) VALUES ($1, NULL, true, false)`,
        [randomUUID()],
      ),
    ).rejects.toThrow(/ck_household_private_shares_everything/);
  });

  it('removes sessions, preferences and memberships with the user, keeps audit events', async () => {
    const userId = await insertUser('cascade@example.org');
    const householdId = randomUUID();
    await dataSource.query(
      `INSERT INTO household (id, is_private, created_by) VALUES ($1, true, $2)`,
      [householdId, userId],
    );
    await dataSource.query(
      `INSERT INTO household_member (household_id, user_id, role) VALUES ($1, $2, 'admin')`,
      [householdId, userId],
    );
    await dataSource.query(`INSERT INTO user_preferences (user_id) VALUES ($1)`, [userId]);
    await dataSource.query(
      `INSERT INTO user_session (id, public_id, user_id, token_hash, csrf_token_hash, created_at, last_seen_at, idle_expires_at, absolute_expires_at, auth_method)
       VALUES ($1, $2, $3, $4, $5, now(), now(), now(), now(), 'password')`,
      [randomUUID(), randomUUID(), userId, Buffer.alloc(32, 1), Buffer.alloc(32, 2)],
    );
    await dataSource.query(
      `INSERT INTO audit_event (id, occurred_at, actor_user_id, action) VALUES ($1, now(), $2, 'auth.signIn.succeeded')`,
      [randomUUID(), userId],
    );

    await dataSource.query(`DELETE FROM app_user WHERE id = $1`, [userId]);

    const count = async (sql: string) => Number((await dataSource.query(sql, [userId]))[0].count);
    expect(await count(`SELECT count(*) FROM user_session WHERE user_id = $1`)).toBe(0);
    expect(await count(`SELECT count(*) FROM user_preferences WHERE user_id = $1`)).toBe(0);
    expect(await count(`SELECT count(*) FROM household_member WHERE user_id = $1`)).toBe(0);
    const [household] = await dataSource.query(`SELECT created_by FROM household WHERE id = $1`, [
      householdId,
    ]);
    expect(household).toEqual({ created_by: null });
    const events: unknown[] = await dataSource.query(
      `SELECT actor_user_id FROM audit_event WHERE action = 'auth.signIn.succeeded'`,
    );
    expect(events).toEqual([{ actor_user_id: null }]);
  });

  it('defines audit_event and rate_limit_counter', async () => {
    expect(await columns('audit_event')).toEqual([
      'id uuid',
      'occurred_at timestamp with time zone',
      'actor_user_id uuid null',
      'household_id uuid null',
      'action text',
      'target_type text null',
      'target_id uuid null',
      'meta jsonb',
    ]);
    expect(await constraintNames('audit_event')).toEqual([
      'fk_audit_event_actor_user_id',
      'ix_audit_event_occurred_at',
      'pk_audit_event',
    ]);
    expect(await columns('rate_limit_counter')).toEqual([
      'key_hash bytea',
      'window_start timestamp with time zone',
      'hits integer',
    ]);
    expect(await constraintNames('rate_limit_counter')).toEqual([
      'ck_rate_limit_counter_key_hash_length',
      'ix_rate_limit_counter_window_start',
      'pk_rate_limit_counter',
    ]);
  });
});
