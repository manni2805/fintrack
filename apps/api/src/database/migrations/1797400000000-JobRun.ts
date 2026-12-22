import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * When a job of the API last ran without a failure (data model: `job_run`; S34).
 *
 * - One row per job, written over by every good run. Empty until the first one, which comes with the
 *   start of the API right after this migration.
 * - Reverting drops only these times.
 */
export class JobRun1797400000000 implements MigrationInterface {
  name = 'JobRun1797400000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE job_run (
        job text NOT NULL,
        succeeded_at timestamptz NOT NULL,
        CONSTRAINT pk_job_run PRIMARY KEY (job)
      )`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE job_run');
  }
}
