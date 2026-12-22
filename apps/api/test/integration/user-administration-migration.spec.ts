import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { createTestDatabase, undoThrough } from './support.js';

/** The last sign-in of people who used FinTrack before it was stored (ADR 0030). */
describe('the migration for the administration of users', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = new DataSource(createDataSourceOptions(await createTestDatabase()));
    await dataSource.initialize();
    await dataSource.runMigrations({ transaction: 'each' });
    await undoThrough(dataSource, 'UserAdministration1797370000000');
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  const user = async (name: string) => {
    const [row] = (await dataSource.query(
      `INSERT INTO app_user (id, email, name) VALUES (gen_random_uuid(), $1, $2) RETURNING id`,
      [`${name}@example.test`, name],
    )) as { id: string }[];
    return row!.id;
  };
  const event = (action: string, actor: string | null, target: string | null, at: string) =>
    dataSource.query(
      `INSERT INTO audit_event (id, occurred_at, actor_user_id, action, target_type, target_id)
       VALUES (gen_random_uuid(), $1, $2, $3, 'app_user', $4)`,
      [at, actor, action, target],
    );

  it('takes the newest completed sign-in of each person from the audit log', async () => {
    const [often, never] = [await user('often'), await user('never')];
    await event('auth.signIn.succeeded', often, null, '2026-12-03T08:00:00Z');
    await event('auth.signIn.succeeded', often, null, '2026-12-05T09:30:00Z');
    await event('auth.signIn.succeeded', often, null, '2026-12-04T08:00:00Z');
    await event('auth.signOut', often, null, '2026-12-06T08:00:00Z');
    await event('auth.signIn.mfaRequired', null, never, '2026-12-06T08:00:00Z');
    await event('auth.signIn.succeeded', null, null, '2026-12-07T08:00:00Z');

    await dataSource.runMigrations({ transaction: 'each' });
    expect(
      await dataSource.query(
        'SELECT name, last_sign_in_at, deactivated_at FROM app_user ORDER BY name',
      ),
    ).toEqual([
      { name: 'never', last_sign_in_at: null, deactivated_at: null },
      {
        name: 'often',
        last_sign_in_at: new Date('2026-12-05T09:30:00Z'),
        deactivated_at: null,
      },
    ]);
  });

  it('keeps the people when it is reverted', async () => {
    await undoThrough(dataSource, 'UserAdministration1797370000000');
    expect(await dataSource.query('SELECT name FROM app_user ORDER BY name')).toEqual([
      { name: 'never' },
      { name: 'often' },
    ]);
    await dataSource.runMigrations({ transaction: 'each' });
  });
});
