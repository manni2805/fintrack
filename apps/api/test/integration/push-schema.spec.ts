import { randomBytes, randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { createTestDatabase, publicTables, undoThrough } from './support.js';

/** What the database itself keeps right about the devices with Web Push (ADR 0031). */
describe('the table push_subscription', () => {
  let dataSource: DataSource;
  let userId: string;

  beforeAll(async () => {
    dataSource = new DataSource(createDataSourceOptions(await createTestDatabase()));
    await dataSource.initialize();
    await dataSource.runMigrations({ transaction: 'each' });
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  const addUser = async (): Promise<string> => {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO app_user (id, name, email, password_hash, password_pepper_id, password_changed_at)
       VALUES ($1, 'Erika Musterfrau', $2, 'not-a-hash', 1, now())`,
      [id, `${id}@example.org`],
    );
    return id;
  };

  const addSession = async (): Promise<string> => {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO user_session (id, public_id, user_id, token_hash, csrf_token_hash, created_at,
                                 last_seen_at, idle_expires_at, absolute_expires_at, auth_method)
       VALUES ($1, $2, $3, $4, $5, now(), now(), now(), now(), 'password')`,
      [id, randomUUID(), userId, randomBytes(32), randomBytes(32)],
    );
    return id;
  };

  const subscribe = (sessionId: string, endpoint = `https://push.example/${randomUUID()}`) =>
    dataSource.query(
      `INSERT INTO push_subscription (id, user_id, session_id, endpoint, p256dh, auth, created_at)
       VALUES ($1, $2, $3, $4, 'key', 'secret', now())`,
      [randomUUID(), userId, sessionId, endpoint],
    );

  const count = async (): Promise<number> => {
    const [row] = (await dataSource.query('SELECT count(*)::int AS n FROM push_subscription')) as [
      { n: number },
    ];
    return row.n;
  };

  it('deletes a subscription with its session and with its user', async () => {
    userId = await addUser();
    const [first, second] = [await addSession(), await addSession()];
    await subscribe(first);
    await subscribe(second);
    await dataSource.query('DELETE FROM user_session WHERE id = $1', [first]);
    expect(await count()).toBe(1);
    await dataSource.query('DELETE FROM app_user WHERE id = $1', [userId]);
    expect(await count()).toBe(0);
  });

  it('holds an endpoint and a session only once', async () => {
    userId = await addUser();
    const [first, second] = [await addSession(), await addSession()];
    await subscribe(first, 'https://push.example/one');
    await expect(subscribe(second, 'https://push.example/one')).rejects.toThrow(
      /uq_push_subscription_endpoint/,
    );
    await expect(subscribe(first)).rejects.toThrow(/uq_push_subscription_session_id/);
  });

  it('takes a long endpoint, but only https and at most 2048 bytes', async () => {
    userId = await addUser();
    const endpoint = (length: number) =>
      `https://push.example/${randomBytes(length).toString('base64url')}`.slice(0, length);
    await subscribe(await addSession(), endpoint(2048));
    const session = await addSession();
    await expect(subscribe(session, endpoint(2049))).rejects.toThrow(
      /ck_push_subscription_endpoint/,
    );
    await expect(subscribe(session, 'http://push.example/x')).rejects.toThrow(
      /ck_push_subscription_endpoint/,
    );
  });

  it('can be reverted and run again', async () => {
    await undoThrough(dataSource, 'PushSubscriptions1797410000000');
    expect(await publicTables(dataSource)).not.toContain('push_subscription');
    await dataSource.runMigrations({ transaction: 'each' });
    expect(await count()).toBe(0);
  });
});
