import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { createTestDatabase, undoThrough } from './support.js';

/** The time zone of a household (ADR 0031). */
describe('the migration for the time zone of a household', () => {
  let dataSource: DataSource;
  const id = randomUUID();

  beforeAll(async () => {
    dataSource = new DataSource(createDataSourceOptions(await createTestDatabase()));
    await dataSource.initialize();
    await dataSource.runMigrations({ transaction: 'each' });
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  const stored = () => dataSource.query('SELECT id, name, time_zone FROM household');
  const change = (timeZone: string | null) =>
    dataSource.query('UPDATE household SET time_zone = $1', [timeZone]);

  it('gives Berlin to every household there is, and to a new one', async () => {
    await undoThrough(dataSource, 'HouseholdTimeZone1797450000000');
    await dataSource.query(
      `INSERT INTO household (id, name, is_private) VALUES ($1, 'Wir zwei', false)`,
      [id],
    );
    await dataSource.runMigrations({ transaction: 'each' });
    expect(await stored()).toEqual([{ id, name: 'Wir zwei', time_zone: 'Europe/Berlin' }]);
  });

  it('needs a name of 1 to 64 characters', async () => {
    await expect(change(null)).rejects.toThrow(/null value/);
    await expect(change('')).rejects.toThrow(/ck_household_time_zone_length/);
    await expect(change('x'.repeat(65))).rejects.toThrow(/ck_household_time_zone_length/);
    // A name this version does not know is no reason to refuse the row.
    await change('Mars/Olympus_Mons');
  });

  it('can be reverted and run again: the household stays, its choice does not', async () => {
    await undoThrough(dataSource, 'HouseholdTimeZone1797450000000');
    expect(await dataSource.query('SELECT id FROM household')).toEqual([{ id }]);
    await dataSource.runMigrations({ transaction: 'each' });
    expect(await stored()).toEqual([{ id, name: 'Wir zwei', time_zone: 'Europe/Berlin' }]);
  });
});
