import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { createTestDatabase } from './support.js';

/**
 * Columns of the type `date` have no time zone. The driver would turn them into midnight of the
 * process's time zone; Samoa skipped 30 December 2011, so that day would come back as the 31st.
 */
describe('calendar dates in a process outside UTC', () => {
  const before = process.env['TZ'];
  let dataSource: DataSource;

  beforeAll(async () => {
    process.env['TZ'] = 'Pacific/Apia';
    dataSource = new DataSource(createDataSourceOptions(await createTestDatabase()));
    await dataSource.initialize();
  });

  afterAll(async () => {
    await dataSource.destroy();
    if (before === undefined) delete process.env['TZ'];
    else process.env['TZ'] = before;
  });

  it('really runs in another time zone', () => {
    expect(new Date(2026, 11, 14).getTimezoneOffset()).toBe(-13 * 60);
    expect(new Date(2011, 11, 30).getDate()).toBe(31);
  });

  it.each(['2011-12-30', '2000-01-01', '2026-12-14', '2199-12-31'])(
    'reads and writes %s as it is',
    async (day) => {
      expect(
        await dataSource.query('SELECT $1::date AS stored, $1::date::text AS text', [day]),
      ).toEqual([{ stored: day, text: day }]);
    },
  );

  it('still reads a point in time as a Date', async () => {
    expect(await dataSource.query(`SELECT timestamptz '2026-12-14T09:00:00Z' AS at`)).toEqual([
      { at: new Date('2026-12-14T09:00:00Z') },
    ]);
  });
});
