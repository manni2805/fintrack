import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { createTestDatabase, publicTables, undoThrough } from './support.js';

/** When a job last ran without a failure (S34). */
describe('the migration for the runs of the jobs', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = new DataSource(createDataSourceOptions(await createTestDatabase()));
    await dataSource.initialize();
    await dataSource.runMigrations({ transaction: 'each' });
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  it('makes an empty table with one row per job', async () => {
    expect(await dataSource.query('SELECT * FROM job_run')).toEqual([]);
    expect(
      await dataSource.query(
        `SELECT column_name, data_type, is_nullable FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'job_run' ORDER BY ordinal_position`,
      ),
    ).toEqual([
      { column_name: 'job', data_type: 'text', is_nullable: 'NO' },
      { column_name: 'succeeded_at', data_type: 'timestamp with time zone', is_nullable: 'NO' },
    ]);
    const add = () => dataSource.query("INSERT INTO job_run VALUES ('rates.run', now())");
    await add();
    await expect(add()).rejects.toThrow(/pk_job_run/);
  });

  it('can be reverted and run again', async () => {
    await undoThrough(dataSource, 'JobRun1797400000000');
    expect(await publicTables(dataSource)).not.toContain('job_run');
    await dataSource.runMigrations({ transaction: 'each' });
    expect(await dataSource.query('SELECT * FROM job_run')).toEqual([]);
  });
});
