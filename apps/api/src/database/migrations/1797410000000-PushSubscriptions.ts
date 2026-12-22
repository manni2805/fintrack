import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The devices that get Web Push (ADR 0031, data model: `push_subscription`).
 *
 * - Bound to the session it was made in: every way to end a session deletes the row in the same
 *   statement (`ON DELETE CASCADE`), so no code has to remember it.
 * - One per session and one per endpoint: a browser has one, whoever is signed in.
 * - The endpoint is limited, because an index entry of PostgreSQL holds at most about 2700 bytes.
 * - Reverting it deletes the subscriptions; every device has to turn Web Push on again.
 */
export class PushSubscriptions1797410000000 implements MigrationInterface {
  name = 'PushSubscriptions1797410000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE push_subscription (
        id uuid NOT NULL,
        user_id uuid NOT NULL,
        session_id uuid NOT NULL,
        endpoint text NOT NULL,
        p256dh text NOT NULL,
        auth text NOT NULL,
        created_at timestamptz NOT NULL,
        CONSTRAINT pk_push_subscription PRIMARY KEY (id),
        CONSTRAINT uq_push_subscription_endpoint UNIQUE (endpoint),
        CONSTRAINT uq_push_subscription_session_id UNIQUE (session_id),
        CONSTRAINT ck_push_subscription_endpoint
          CHECK (endpoint LIKE 'https://%' AND octet_length(endpoint) <= 2048),
        CONSTRAINT fk_push_subscription_user_id FOREIGN KEY (user_id)
          REFERENCES app_user (id) ON DELETE CASCADE,
        CONSTRAINT fk_push_subscription_session_id FOREIGN KEY (session_id)
          REFERENCES user_session (id) ON DELETE CASCADE
      )`);
    await queryRunner.query(
      'CREATE INDEX ix_push_subscription_user_id ON push_subscription (user_id)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE push_subscription');
  }
}
