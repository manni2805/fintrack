import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Tables of the authentication slice (data model: Instance, Identity and sessions, audit_event,
 * rate_limit_counter): the instance settings, users, sessions (including anonymous pre-sessions),
 * preferences, the audit log, the rate-limit counters, and the households and memberships as far as
 * setup needs them for the private household. Invitations and reset tokens come with their slices.
 *
 * `citext` makes the e-mail address unique without regard to case. It is a trusted extension, so
 * the database owner can create it without superuser rights (PostgreSQL 13 or newer).
 */
export class AuthFoundation1796742000000 implements MigrationInterface {
  name = 'AuthFoundation1796742000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS citext`);

    await queryRunner.query(`
      CREATE TABLE app_user (
        id uuid NOT NULL,
        name text NOT NULL,
        username citext NULL,
        email citext NOT NULL,
        email_verified_at timestamptz NULL,
        password_hash text NOT NULL,
        password_pepper_id smallint NOT NULL,
        password_changed_at timestamptz NOT NULL,
        is_instance_admin boolean NOT NULL DEFAULT false,
        photo bytea NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_app_user PRIMARY KEY (id),
        CONSTRAINT uq_app_user_email UNIQUE (email),
        CONSTRAINT uq_app_user_username UNIQUE (username),
        CONSTRAINT ck_app_user_name_not_blank CHECK (btrim(name) <> ''),
        CONSTRAINT ck_app_user_username_format CHECK (username ~ '^[a-z0-9._]{3,20}$'),
        CONSTRAINT ck_app_user_password_pepper_id CHECK (password_pepper_id >= 1)
      )`);

    await queryRunner.query(`
      CREATE TABLE instance_settings (
        id smallint NOT NULL,
        registration_mode text NOT NULL,
        setup_completed_at timestamptz NULL,
        household_invite_signup boolean NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        updated_by uuid NULL,
        CONSTRAINT pk_instance_settings PRIMARY KEY (id),
        CONSTRAINT ck_instance_settings_single_row CHECK (id = 1),
        CONSTRAINT ck_instance_settings_registration_mode
          CHECK (registration_mode IN ('open', 'invite', 'closed')),
        CONSTRAINT fk_instance_settings_updated_by FOREIGN KEY (updated_by)
          REFERENCES app_user (id) ON DELETE SET NULL
      )`);

    await queryRunner.query(`
      CREATE TABLE user_session (
        id uuid NOT NULL,
        public_id uuid NOT NULL,
        user_id uuid NULL,
        token_hash bytea NOT NULL,
        csrf_token_hash bytea NOT NULL,
        created_at timestamptz NOT NULL,
        last_seen_at timestamptz NOT NULL,
        idle_expires_at timestamptz NOT NULL,
        absolute_expires_at timestamptz NOT NULL,
        reauthenticated_at timestamptz NULL,
        user_agent text NULL,
        CONSTRAINT pk_user_session PRIMARY KEY (id),
        CONSTRAINT uq_user_session_public_id UNIQUE (public_id),
        CONSTRAINT uq_user_session_token_hash UNIQUE (token_hash),
        CONSTRAINT ck_user_session_token_hash_length CHECK (octet_length(token_hash) = 32),
        CONSTRAINT ck_user_session_csrf_token_hash_length
          CHECK (octet_length(csrf_token_hash) = 32),
        CONSTRAINT fk_user_session_user_id FOREIGN KEY (user_id)
          REFERENCES app_user (id) ON DELETE CASCADE
      )`);
    await queryRunner.query(`CREATE INDEX ix_user_session_user_id ON user_session (user_id)`);

    await queryRunner.query(`
      CREATE TABLE household (
        id uuid NOT NULL,
        name text NULL,
        is_private boolean NOT NULL,
        share_goals boolean NOT NULL DEFAULT true,
        share_rates boolean NOT NULL DEFAULT true,
        share_balances boolean NOT NULL DEFAULT true,
        share_exemption boolean NOT NULL DEFAULT true,
        created_by uuid NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_household PRIMARY KEY (id),
        CONSTRAINT ck_household_shared_has_name CHECK (is_private OR name IS NOT NULL),
        CONSTRAINT ck_household_name_length CHECK (char_length(name) BETWEEN 1 AND 30),
        CONSTRAINT ck_household_private_shares_everything
          CHECK (NOT is_private OR (share_goals AND share_rates AND share_balances AND share_exemption)),
        CONSTRAINT fk_household_created_by FOREIGN KEY (created_by)
          REFERENCES app_user (id) ON DELETE SET NULL
      )`);

    await queryRunner.query(`
      CREATE TABLE household_member (
        household_id uuid NOT NULL,
        user_id uuid NOT NULL,
        role text NOT NULL,
        can_edit boolean NOT NULL DEFAULT false,
        joined_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_household_member PRIMARY KEY (household_id, user_id),
        CONSTRAINT ck_household_member_role CHECK (role IN ('admin', 'member')),
        CONSTRAINT fk_household_member_household_id FOREIGN KEY (household_id)
          REFERENCES household (id) ON DELETE CASCADE,
        CONSTRAINT fk_household_member_user_id FOREIGN KEY (user_id)
          REFERENCES app_user (id) ON DELETE CASCADE
      )`);
    await queryRunner.query(
      `CREATE INDEX ix_household_member_user_id ON household_member (user_id)`,
    );

    // Missing keys in the JSON columns mean "the default"; the preferences API defines them.
    await queryRunner.query(`
      CREATE TABLE user_preferences (
        user_id uuid NOT NULL,
        active_household_id uuid NULL,
        theme text NOT NULL DEFAULT 'system',
        accent text NOT NULL DEFAULT 'petrol',
        palette text NOT NULL DEFAULT 'standard',
        language_code text NULL,
        notifications jsonb NOT NULL DEFAULT '{}',
        page_views jsonb NOT NULL DEFAULT '{}',
        page_layouts jsonb NOT NULL DEFAULT '{}',
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT pk_user_preferences PRIMARY KEY (user_id),
        CONSTRAINT ck_user_preferences_theme CHECK (theme IN ('system', 'light', 'dark')),
        CONSTRAINT ck_user_preferences_accent
          CHECK (accent IN ('petrol', 'blue', 'violet', 'berry')),
        CONSTRAINT ck_user_preferences_palette CHECK (palette IN ('standard', 'soft')),
        CONSTRAINT ck_user_preferences_language_code CHECK (language_code IN ('de', 'en')),
        CONSTRAINT fk_user_preferences_user_id FOREIGN KEY (user_id)
          REFERENCES app_user (id) ON DELETE CASCADE,
        CONSTRAINT fk_user_preferences_active_household_id FOREIGN KEY (active_household_id)
          REFERENCES household (id) ON DELETE SET NULL
      )`);

    // household_id has no foreign key on purpose: events outlive the household.
    await queryRunner.query(`
      CREATE TABLE audit_event (
        id uuid NOT NULL,
        occurred_at timestamptz NOT NULL,
        actor_user_id uuid NULL,
        household_id uuid NULL,
        action text NOT NULL,
        target_type text NULL,
        target_id uuid NULL,
        meta jsonb NOT NULL DEFAULT '{}',
        CONSTRAINT pk_audit_event PRIMARY KEY (id),
        CONSTRAINT fk_audit_event_actor_user_id FOREIGN KEY (actor_user_id)
          REFERENCES app_user (id) ON DELETE SET NULL
      )`);
    await queryRunner.query(`CREATE INDEX ix_audit_event_occurred_at ON audit_event (occurred_at)`);

    await queryRunner.query(`
      CREATE TABLE rate_limit_counter (
        key_hash bytea NOT NULL,
        window_start timestamptz NOT NULL,
        hits integer NOT NULL,
        CONSTRAINT pk_rate_limit_counter PRIMARY KEY (key_hash, window_start),
        CONSTRAINT ck_rate_limit_counter_key_hash_length CHECK (octet_length(key_hash) = 32)
      )`);
    await queryRunner.query(
      `CREATE INDEX ix_rate_limit_counter_window_start ON rate_limit_counter (window_start)`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE rate_limit_counter`);
    await queryRunner.query(`DROP TABLE audit_event`);
    await queryRunner.query(`DROP TABLE user_preferences`);
    await queryRunner.query(`DROP TABLE household_member`);
    await queryRunner.query(`DROP TABLE household`);
    await queryRunner.query(`DROP TABLE user_session`);
    await queryRunner.query(`DROP TABLE instance_settings`);
    await queryRunner.query(`DROP TABLE app_user`);
    await queryRunner.query(`DROP EXTENSION IF EXISTS citext`);
  }
}
