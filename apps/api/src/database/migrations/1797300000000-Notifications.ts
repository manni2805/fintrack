import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The in-app notifications of the users (data model: notification; ADR 0026).
 *
 * - `fk_notification_household_member` ties a notification to the membership of its recipient: when
 *   the membership ends (leave, removal, dissolve, account deletion) the notifications of that
 *   household go in the same statement, and none can be made for somebody who is not a member.
 * - `uq_notification_dedupe` makes each notification once per user, kind, subject and day, so a
 *   second run, a restart or two API processes cannot make it twice (`ON CONFLICT DO NOTHING`).
 * - `household_id` is not null: every kind so far belongs to a household. The data model allows
 *   null for notifications of the user alone (the test notification), which come later.
 * - A new, empty table: nothing to backfill.
 */
export class Notifications1797300000000 implements MigrationInterface {
  name = 'Notifications1797300000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE notification (
        id uuid NOT NULL,
        user_id uuid NOT NULL,
        household_id uuid NOT NULL,
        kind text NOT NULL,
        subject_id uuid NOT NULL,
        about_date date NOT NULL,
        params jsonb NOT NULL,
        target jsonb NOT NULL,
        created_at timestamptz NOT NULL,
        read_at timestamptz NULL,
        CONSTRAINT pk_notification PRIMARY KEY (id),
        CONSTRAINT ck_notification_kind CHECK (kind IN
          ('rateReminder', 'rateExecuted', 'goalDue', 'goalReached', 'accountAttention')),
        CONSTRAINT ck_notification_params CHECK (jsonb_typeof(params) = 'object'),
        CONSTRAINT ck_notification_target CHECK (jsonb_typeof(target) = 'object'),
        CONSTRAINT ck_notification_about_date_range
          CHECK (about_date BETWEEN '2000-01-01' AND '2199-12-31'),
        CONSTRAINT fk_notification_user_id FOREIGN KEY (user_id)
          REFERENCES app_user (id) ON DELETE CASCADE,
        CONSTRAINT fk_notification_household_id FOREIGN KEY (household_id)
          REFERENCES household (id) ON DELETE CASCADE,
        CONSTRAINT fk_notification_household_member FOREIGN KEY (household_id, user_id)
          REFERENCES household_member (household_id, user_id) ON DELETE CASCADE
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX uq_notification_dedupe
         ON notification (user_id, kind, subject_id, about_date)`,
    );
    // The list of a user, newest first, and keeping the newest 80.
    await queryRunner.query(
      `CREATE INDEX ix_notification_user_id_created_at
         ON notification (user_id, created_at DESC, id DESC)`,
    );
    // A membership or a household that goes.
    await queryRunner.query(
      `CREATE INDEX ix_notification_household_id_user_id ON notification (household_id, user_id)`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE notification`);
  }
}
