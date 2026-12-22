import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { createTestDatabase } from './support.js';

const MIGRATION = 'SingleAdministrator1797360000000';

/** From a flag on the user to exactly one administrator in the settings (ADR 0030). */
describe('the migration to one administrator', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = new DataSource(createDataSourceOptions(await createTestDatabase()));
    await dataSource.initialize();
    await dataSource.runMigrations({ transaction: 'each' });
    await dataSource.undoLastMigration({ transaction: 'each' });
  });

  beforeEach(async () => {
    await dataSource.query('DELETE FROM instance_settings; DELETE FROM app_user');
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  /** The first start of the API writes the row, the setup completes it. */
  const settings = (setUp: boolean) =>
    dataSource.query(
      `INSERT INTO instance_settings (id, registration_mode, household_invite_signup, setup_completed_at)
       VALUES (1, 'invite', false, $1)`,
      [setUp ? new Date('2026-12-01T08:00:00Z') : null],
    );
  const user = async (name: string, flagged: boolean, createdAt = '2026-12-01T08:00:00Z') => {
    const [row] = (await dataSource.query(
      `INSERT INTO app_user (id, email, name, is_instance_admin, created_at)
       VALUES (gen_random_uuid(), $1, $2, $3, $4) RETURNING id`,
      [`${name}@example.test`, name, flagged, createdAt],
    )) as { id: string }[];
    return row!.id;
  };
  const migrate = async () =>
    (await dataSource.runMigrations({ transaction: 'each' })).map(({ name }) => name);
  const revert = () => dataSource.undoLastMigration({ transaction: 'each' });
  const administrator = () =>
    dataSource.query('SELECT admin_user_id, setup_completed_at FROM instance_settings');
  const flagged = () =>
    dataSource.query('SELECT name FROM app_user WHERE is_instance_admin ORDER BY name');

  it('takes over the one with the flag, and gives the flag back when reverted', async () => {
    await settings(true);
    await user('member', false, '2026-11-01T08:00:00Z');
    const admin = await user('admin', true);
    expect(await migrate()).toEqual([MIGRATION]);
    expect(await administrator()).toEqual([
      { admin_user_id: admin, setup_completed_at: new Date('2026-12-01T08:00:00Z') },
    ]);
    await revert();
    expect(await flagged()).toEqual([{ name: 'admin' }]);
  });

  it('takes the oldest of several', async () => {
    await settings(true);
    await user('younger', true, '2026-12-03T08:00:00Z');
    const oldest = await user('oldest', true, '2026-12-02T08:00:00Z');
    await migrate();
    expect(await administrator()).toMatchObject([{ admin_user_id: oldest }]);
    await revert();
    expect(await flagged()).toEqual([{ name: 'oldest' }]);
  });

  it('takes the smaller id of two from the same moment', async () => {
    await settings(true);
    const ids = [await user('one', true), await user('two', true)].sort();
    await migrate();
    expect(await administrator()).toMatchObject([{ admin_user_id: ids[0] }]);
    await revert();
  });

  it('leaves an instance alone that is not set up', async () => {
    await settings(false);
    expect(await migrate()).toEqual([MIGRATION]);
    expect(await administrator()).toEqual([{ admin_user_id: null, setup_completed_at: null }]);
    await revert();
  });

  it.each([
    ['set up', true],
    ['with users, but never set up', false],
  ])('stops for an instance %s without a flag, and changes nothing', async (_, setUp) => {
    await settings(setUp);
    await user('member', false);
    const error = await migrate().catch((reason: unknown) => reason as Error);
    expect(error).toBeInstanceOf(Error);
    const { message } = error as Error;
    expect(message).toContain('No user is the administrator');
    expect(message).toContain('UPDATE app_user SET is_instance_admin = true');
    expect(message).not.toContain('member@example.test');
    expect(await flagged()).toEqual([]);

    await dataSource.query('UPDATE app_user SET is_instance_admin = true');
    expect(await migrate()).toEqual([MIGRATION]);
    await revert();
  });

  it('stops for a flag without settings to keep it in', async () => {
    await user('admin', true);
    await expect(migrate()).rejects.toThrow('instance_settings has no row');
  });
});
