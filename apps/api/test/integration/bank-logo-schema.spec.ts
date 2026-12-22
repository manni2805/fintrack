import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { png } from '../images.js';
import { createTestDatabase } from './support.js';

/** The table of a household's own bank logos (data model: bank_logo). */
describe('bank logo schema', () => {
  let dataSource: DataSource;
  let image: Buffer;

  beforeAll(async () => {
    dataSource = new DataSource(createDataSourceOptions(await createTestDatabase()));
    await dataSource.initialize();
    await dataSource.runMigrations({ transaction: 'each' });
    image = await png(128, 128);
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  const insertHousehold = async () => {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO household (id, name, is_private) VALUES ($1, 'Wir zwei', false)`,
      [id],
    );
    return id;
  };
  const insertLogo = (
    householdId: string,
    values: { bankKey?: string; image?: Buffer; uploadedBy?: string } = {},
  ) =>
    dataSource.query(
      `INSERT INTO bank_logo (household_id, bank_key, image, version, uploaded_by, uploaded_at)
       VALUES ($1, $2, $3, gen_random_uuid(), $4, now())`,
      [householdId, values.bankKey ?? 'ing', values.image ?? image, values.uploadedBy ?? null],
    );
  const logosOf = (householdId: string) =>
    dataSource.query('SELECT bank_key, uploaded_by FROM bank_logo WHERE household_id = $1', [
      householdId,
    ]);

  it('has the columns of the data model', async () => {
    const rows: { column: string }[] = await dataSource.query(
      `SELECT column_name || ' ' || data_type
              || CASE is_nullable WHEN 'YES' THEN ' null' ELSE '' END AS "column"
         FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'bank_logo' ORDER BY ordinal_position`,
    );
    expect(rows.map(({ column }) => column)).toEqual([
      'household_id uuid',
      'bank_key text',
      'image bytea',
      'version uuid',
      'uploaded_by uuid null',
      'uploaded_at timestamp with time zone',
    ]);
  });

  it('names every constraint and index', async () => {
    const rows: { name: string }[] = await dataSource.query(
      `SELECT conname AS name FROM pg_constraint
        WHERE conrelid = 'bank_logo'::regclass AND contype <> 'n'
       UNION SELECT indexname FROM pg_indexes
        WHERE schemaname = 'public' AND tablename = 'bank_logo'
       ORDER BY name`,
    );
    expect(rows.map(({ name }) => name)).toEqual([
      'ck_bank_logo_bank_key_not_blank',
      'ck_bank_logo_image_png',
      'ck_bank_logo_image_size',
      'fk_bank_logo_household_id',
      'fk_bank_logo_uploaded_by',
      'ix_bank_logo_uploaded_by',
      'pk_bank_logo',
    ]);
  });

  it('keeps one logo per bank and household', async () => {
    const [first, second] = [await insertHousehold(), await insertHousehold()];
    await insertLogo(first);
    await insertLogo(first, { bankKey: 'dkb' });
    await insertLogo(second);
    await expect(insertLogo(first)).rejects.toThrow(/pk_bank_logo/);
  });

  it('refuses an empty bank key and everything that cannot be an image drawn anew', async () => {
    const householdId = await insertHousehold();
    await expect(insertLogo(householdId, { bankKey: ' ' })).rejects.toThrow(
      /ck_bank_logo_bank_key_not_blank/,
    );
    await expect(insertLogo(householdId, { image: Buffer.from('<svg/>') })).rejects.toThrow(
      /ck_bank_logo_image_png/,
    );
    const large = Buffer.concat([image, Buffer.alloc(128 * 1024)]);
    await expect(insertLogo(householdId, { image: large })).rejects.toThrow(
      /ck_bank_logo_image_size/,
    );
  });

  it('goes with the household, but not with the user who uploaded it', async () => {
    const householdId = await insertHousehold();
    const userId = randomUUID();
    await dataSource.query(
      `INSERT INTO app_user (id, name, email, password_hash, password_pepper_id, password_changed_at)
       VALUES ($1, 'Erika Musterfrau', 'logo-schema@example.org', 'not-a-hash', 1, now())`,
      [userId],
    );
    await insertLogo(householdId, { uploadedBy: userId });
    await dataSource.query('DELETE FROM app_user WHERE id = $1', [userId]);
    expect(await logosOf(householdId)).toEqual([{ bank_key: 'ing', uploaded_by: null }]);
    await dataSource.query('DELETE FROM household WHERE id = $1', [householdId]);
    expect(await logosOf(householdId)).toEqual([]);
  });
});
