import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { Notification } from '../../src/notifications/notification.entity.js';
import { createTestDatabase } from './support.js';

/** The notifications of the users (data model: notification, ADR 0026). */
describe('notification schema', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = new DataSource(createDataSourceOptions(await createTestDatabase()));
    await dataSource.initialize();
    await dataSource.runMigrations({ transaction: 'each' });
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  const now = new Date('2026-12-15T09:00:00Z');

  const insertUser = async () => {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO app_user (id, email, name, password_hash, password_pepper_id, password_changed_at)
       VALUES ($1, $2, 'Name', 'hash', 1, now())`,
      [id, `${id}@example.org`],
    );
    return id;
  };

  /** A shared household with its members. */
  const insertHousehold = async (...members: string[]) => {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO household (id, name, is_private) VALUES ($1, 'Wir zwei', false)`,
      [id],
    );
    for (const userId of members) {
      await dataSource.query(
        `INSERT INTO household_member (household_id, user_id, role) VALUES ($1, $2, 'member')`,
        [id, userId],
      );
    }
    return id;
  };

  const insertNotification = async (
    userId: string,
    householdId: string,
    values: Partial<Notification> = {},
  ) => {
    const id = randomUUID();
    await dataSource.getRepository(Notification).insert({
      id,
      userId,
      householdId,
      kind: 'goalReached',
      subjectId: randomUUID(),
      aboutDate: '2026-12-15',
      params: { goalName: 'Urlaub', amountCents: 54_000 },
      target: { goalId: randomUUID() },
      createdAt: now,
      ...values,
    });
    return id;
  };

  const count = async (userId: string) =>
    (
      (await dataSource.query('SELECT count(*)::int AS n FROM notification WHERE user_id = $1', [
        userId,
      ])) as [{ n: number }]
    )[0].n;

  it('has the columns of the data model', async () => {
    const rows: { column_name: string; data_type: string; is_nullable: string }[] =
      await dataSource.query(
        `SELECT column_name, data_type, is_nullable FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'notification' ORDER BY ordinal_position`,
      );
    expect(
      rows.map(
        (row) => `${row.column_name} ${row.data_type}${row.is_nullable === 'YES' ? ' null' : ''}`,
      ),
    ).toEqual([
      'id uuid',
      'user_id uuid',
      'household_id uuid null',
      'kind text',
      'subject_id uuid',
      'about_date date',
      'params jsonb',
      'target jsonb',
      'created_at timestamp with time zone',
      'read_at timestamp with time zone null',
    ]);
  });

  it('names every constraint and index', async () => {
    const rows: { name: string }[] = await dataSource.query(
      `SELECT conname AS name FROM pg_constraint
        WHERE conrelid = 'notification'::regclass AND contype <> 'n'
       UNION SELECT indexname FROM pg_indexes
        WHERE schemaname = 'public' AND tablename = 'notification'
       ORDER BY name`,
    );
    expect(rows.map((row) => row.name)).toEqual([
      'ck_notification_about_date_range',
      'ck_notification_household_id',
      'ck_notification_kind',
      'ck_notification_params',
      'ck_notification_target',
      'fk_notification_household_id',
      'fk_notification_household_member',
      'fk_notification_user_id',
      'ix_notification_household_id_user_id',
      'ix_notification_user_id_created_at',
      'pk_notification',
      'uq_notification_dedupe',
    ]);
  });

  it('starts unread', async () => {
    const user = await insertUser();
    const id = await insertNotification(user, await insertHousehold(user));
    expect(await dataSource.getRepository(Notification).findOneByOrFail({ id })).toMatchObject({
      readAt: null,
      aboutDate: '2026-12-15',
    });
  });

  it('refuses a notification for somebody who is not a member of the household', async () => {
    const [member, other] = [await insertUser(), await insertUser()];
    const household = await insertHousehold(member);
    await expect(insertNotification(other, household)).rejects.toThrow(
      /fk_notification_household_member/,
    );
  });

  it('keeps one notification per user, kind, subject and day', async () => {
    const user = await insertUser();
    const household = await insertHousehold(user);
    const subjectId = randomUUID();
    await insertNotification(user, household, { subjectId });
    await expect(insertNotification(user, household, { subjectId })).rejects.toThrow(
      /uq_notification_dedupe/,
    );
    await insertNotification(user, household, { subjectId, aboutDate: '2026-12-16' });
    await insertNotification(user, household, { subjectId, kind: 'goalDue' });
    expect(await count(user)).toBe(3);
  });

  it('accepts the household activity', async () => {
    const user = await insertUser();
    const id = await insertNotification(user, await insertHousehold(user), {
      kind: 'householdActivity',
      params: { change: 'joined', memberName: 'Anna' },
      target: { memberId: randomUUID() },
    });
    expect(await dataSource.getRepository(Notification).findOneByOrFail({ id })).toMatchObject({
      kind: 'householdActivity',
    });
  });

  it('accepts the 80 % of an exemption order', async () => {
    const user = await insertUser();
    const id = await insertNotification(user, await insertHousehold(user), {
      kind: 'exemption80',
      params: { taxYear: 2026, bankKey: 'ing', personNames: ['Anna'], percent: 80 },
      target: { orderId: randomUUID() },
    });
    expect(await dataSource.getRepository(Notification).findOneByOrFail({ id })).toMatchObject({
      kind: 'exemption80',
    });
  });

  it.each<[string, Partial<Notification>, RegExp]>([
    ['an unknown kind', { kind: 'exemption90' as never }, /ck_notification_kind/],
    ['params that are no object', { params: [] as never }, /ck_notification_params/],
    ['a target that is no object', { target: 'goal' as never }, /ck_notification_target/],
    ['a day before 2000', { aboutDate: '1999-12-31' }, /ck_notification_about_date_range/],
  ])('refuses %s', async (_, values, constraint) => {
    const user = await insertUser();
    await expect(insertNotification(user, await insertHousehold(user), values)).rejects.toThrow(
      constraint,
    );
  });

  it('goes with the membership, the household and the user', async () => {
    const [leaving, staying] = [await insertUser(), await insertUser()];
    const household = await insertHousehold(leaving, staying);
    const other = await insertHousehold(leaving);
    await insertNotification(leaving, household);
    await insertNotification(leaving, other);
    await insertNotification(staying, household);

    await dataSource.query(
      'DELETE FROM household_member WHERE household_id = $1 AND user_id = $2',
      [household, leaving],
    );
    expect([await count(leaving), await count(staying)]).toEqual([1, 1]);

    await dataSource.query('DELETE FROM household WHERE id = $1', [household]);
    expect(await count(staying)).toBe(0);

    await dataSource.query('DELETE FROM app_user WHERE id = $1', [leaving]);
    expect(await count(leaving)).toBe(0);
  });
});
