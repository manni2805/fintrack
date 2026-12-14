import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { createTestDatabase } from './support.js';

/** What the database itself refuses for `user_totp` and `user_recovery_code` (ADR 0024). */
describe('second factor schema', () => {
  let dataSource: DataSource;
  let userId: string;

  beforeAll(async () => {
    dataSource = new DataSource(createDataSourceOptions(await createTestDatabase()));
    await dataSource.initialize();
    await dataSource.runMigrations({ transaction: 'each' });
    userId = randomUUID();
    await dataSource.query(
      `INSERT INTO app_user (id, name, email, password_hash, password_pepper_id, password_changed_at)
       VALUES ($1, 'Erika Musterfrau', 'schema@example.org', 'not-a-hash', 1, now())`,
      [userId],
    );
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  const insert = (table: string, row: Record<string, unknown>) =>
    dataSource.query(
      `INSERT INTO ${table} (${Object.keys(row).join(', ')})
       VALUES (${Object.keys(row)
         .map((_, index) => `$${index + 1}`)
         .join(', ')})`,
      Object.values(row),
    );

  it('keeps one complete authenticator per user', async () => {
    const valid = {
      user_id: userId,
      secret: Buffer.alloc(48),
      secret_pepper_id: 1,
      created_at: new Date(),
    };
    const replacement = {
      replacement_secret: Buffer.alloc(48),
      replacement_pepper_id: 1,
      replacement_created_at: new Date(),
    };
    const confirmed = { confirmed_at: new Date(), last_step: 1 };
    const refused: [Record<string, unknown>, RegExp][] = [
      [{ ...valid, secret: Buffer.alloc(20) }, /ck_user_totp_secret_length/],
      [{ ...valid, secret_pepper_id: 0 }, /ck_user_totp_secret_pepper_id/],
      [{ ...valid, confirmed_at: new Date() }, /ck_user_totp_confirmed_with_step/],
      [{ ...valid, ...replacement }, /ck_user_totp_replacement_of_confirmed/],
      [
        { ...valid, ...confirmed, ...replacement, replacement_pepper_id: null },
        /ck_user_totp_replacement_complete/,
      ],
    ];
    for (const [row, constraint] of refused) {
      await expect(insert('user_totp', row)).rejects.toThrow(constraint);
    }
    await insert('user_totp', { ...valid, ...confirmed, ...replacement });
    await expect(insert('user_totp', valid)).rejects.toThrow(/pk_user_totp/);
  });

  it('keeps recovery codes as 32-byte hashes, each once per user', async () => {
    const row = (hash: Buffer) => ({
      id: randomUUID(),
      user_id: userId,
      code_hash: hash,
      created_at: new Date(),
    });
    await insert('user_recovery_code', row(Buffer.alloc(32, 1)));
    await expect(insert('user_recovery_code', row(Buffer.alloc(32, 1)))).rejects.toThrow(
      /uq_user_recovery_code_user_id_code_hash/,
    );
    await expect(insert('user_recovery_code', row(Buffer.alloc(31, 1)))).rejects.toThrow(
      /ck_user_recovery_code_code_hash_length/,
    );
  });
});
