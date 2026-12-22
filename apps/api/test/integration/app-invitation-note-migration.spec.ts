import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { createTestDatabase, undoThrough } from './support.js';

const MIGRATION = 'AppInvitationNote1797390000000';

/** The note of an invitation, for a FinTrack that has invitations already (B35). */
describe('the migration for the note of an app invitation', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = new DataSource(createDataSourceOptions(await createTestDatabase()));
    await dataSource.initialize();
    await dataSource.runMigrations({ transaction: 'each' });
    await undoThrough(dataSource, MIGRATION);
    await dataSource.query(
      `INSERT INTO app_invitation (id, email, token_hash, created_at, expires_at)
       VALUES (gen_random_uuid(), 'invited@example.test', sha256('token'), now(),
               now() + interval '7 days')`,
    );
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  const setNote = (note: string) => dataSource.query('UPDATE app_invitation SET note = $1', [note]);

  it('leaves the invitations there are without a note', async () => {
    await dataSource.runMigrations({ transaction: 'each' });
    expect(await dataSource.query('SELECT email, note FROM app_invitation')).toEqual([
      { email: 'invited@example.test', note: null },
    ]);
  });

  it('takes 1 to 60 characters', async () => {
    await expect(setNote('')).rejects.toThrow(/ck_app_invitation_note_length/);
    await expect(setNote('n'.repeat(61))).rejects.toThrow(/ck_app_invitation_note_length/);
    // Characters, not bytes or UTF-16 units.
    await setNote('🎉'.repeat(60));
  });

  it('keeps the invitations when it is reverted, without their notes', async () => {
    await undoThrough(dataSource, MIGRATION);
    expect(await dataSource.query('SELECT * FROM app_invitation')).toEqual([
      expect.not.objectContaining({ note: expect.anything() }),
    ]);
    await dataSource.runMigrations({ transaction: 'each' });
    expect(await dataSource.query('SELECT email, note FROM app_invitation')).toEqual([
      { email: 'invited@example.test', note: null },
    ]);
  });
});
