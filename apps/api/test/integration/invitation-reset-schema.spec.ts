import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { createTestDatabase } from './support.js';

/**
 * The tables of app invitations and password reset tokens (data model: app_invitation,
 * password_reset_token; ADR 0010, ADR 0012): columns, constraints and the rules the database
 * enforces itself.
 */
describe('invitation and reset token schema', () => {
  let dataSource: DataSource;

  beforeAll(async () => {
    dataSource = new DataSource(createDataSourceOptions(await createTestDatabase()));
    await dataSource.initialize();
    await dataSource.runMigrations({ transaction: 'each' });
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  async function columns(table: string): Promise<string[]> {
    const rows: { column_name: string; data_type: string; is_nullable: string }[] =
      await dataSource.query(
        `SELECT column_name, CASE WHEN data_type = 'USER-DEFINED' THEN udt_name ELSE data_type END AS data_type, is_nullable
           FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1
          ORDER BY ordinal_position`,
        [table],
      );
    return rows.map(
      (row) => `${row.column_name} ${row.data_type}${row.is_nullable === 'YES' ? ' null' : ''}`,
    );
  }

  async function constraintNames(table: string): Promise<string[]> {
    const rows: { name: string }[] = await dataSource.query(
      `SELECT conname AS name FROM pg_constraint WHERE conrelid = $1::regclass AND contype <> 'n'
       UNION SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = $2
       ORDER BY name`,
      [table, table],
    );
    return rows.map((row) => row.name);
  }

  const insertUser = async (email: string) => {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO app_user (id, name, email, password_hash, password_pepper_id, password_changed_at)
       VALUES ($1, 'Erika Musterfrau', $2, '$argon2id$v=19$m=65536,t=3,p=1$c2FsdA$aGFzaA', 1, now())`,
      [id, email],
    );
    return id;
  };

  const hash = (fill: number) => Buffer.alloc(32, fill);

  const insertInvitation = (values: Record<string, unknown> = {}) => {
    const row = {
      id: randomUUID(),
      email: null,
      token_hash: hash(Math.floor(Math.random() * 255)),
      created_by: null,
      created_at: new Date('2026-12-10T08:00:00Z'),
      expires_at: new Date('2026-12-17T08:00:00Z'),
      ...values,
    };
    return dataSource.query(
      `INSERT INTO app_invitation (id, email, token_hash, created_by, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [row.id, row.email, row.token_hash, row.created_by, row.created_at, row.expires_at],
    );
  };

  const insertResetToken = (userId: string, values: Record<string, unknown> = {}) => {
    const row = {
      id: randomUUID(),
      token_hash: hash(Math.floor(Math.random() * 255)),
      origin: 'cli',
      created_at: new Date('2026-12-10T08:00:00Z'),
      expires_at: new Date('2026-12-11T08:00:00Z'),
      used_at: null,
      ...values,
    };
    return dataSource.query(
      `INSERT INTO password_reset_token (id, user_id, token_hash, origin, created_at, expires_at, used_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [row.id, userId, row.token_hash, row.origin, row.created_at, row.expires_at, row.used_at],
    );
  };

  it('adds app_invitation and password_reset_token', async () => {
    const rows: { table_name: string }[] = await dataSource.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'
          AND table_name IN ('app_invitation', 'password_reset_token') ORDER BY table_name`,
    );
    expect(rows.map((row) => row.table_name)).toEqual(['app_invitation', 'password_reset_token']);
  });

  it('defines app_invitation with a unique token hash and a derived status', async () => {
    expect(await columns('app_invitation')).toEqual([
      'id uuid',
      'email citext null',
      'token_hash bytea',
      'created_by uuid null',
      'created_at timestamp with time zone',
      'expires_at timestamp with time zone',
      'accepted_by uuid null',
      'accepted_at timestamp with time zone null',
      'revoked_at timestamp with time zone null',
      'note text null',
    ]);
    expect(await constraintNames('app_invitation')).toEqual([
      'ck_app_invitation_email_not_blank',
      'ck_app_invitation_expires_after_created',
      'ck_app_invitation_note_length',
      'ck_app_invitation_token_hash_length',
      'fk_app_invitation_accepted_by',
      'fk_app_invitation_created_by',
      'pk_app_invitation',
      'uq_app_invitation_token_hash',
    ]);
    await insertInvitation({ token_hash: hash(1) });
    await expect(insertInvitation({ token_hash: hash(1) })).rejects.toThrow(
      /uq_app_invitation_token_hash/,
    );
    await expect(insertInvitation({ token_hash: Buffer.alloc(16) })).rejects.toThrow(
      /ck_app_invitation_token_hash_length/,
    );
    await expect(insertInvitation({ email: '  ' })).rejects.toThrow(
      /ck_app_invitation_email_not_blank/,
    );
    await expect(
      insertInvitation({ expires_at: new Date('2026-12-10T08:00:00Z') }),
    ).rejects.toThrow(/ck_app_invitation_expires_after_created/);
  });

  it('defines password_reset_token with one unused token per user and origin class', async () => {
    expect(await columns('password_reset_token')).toEqual([
      'id uuid',
      'user_id uuid',
      'token_hash bytea',
      'origin text',
      'created_by uuid null',
      'created_at timestamp with time zone',
      'expires_at timestamp with time zone',
      'used_at timestamp with time zone null',
    ]);
    expect(await constraintNames('password_reset_token')).toEqual([
      'ck_password_reset_token_expires_after_created',
      'ck_password_reset_token_origin',
      'ck_password_reset_token_token_hash_length',
      'fk_password_reset_token_created_by',
      'fk_password_reset_token_user_id',
      'pk_password_reset_token',
      'uq_password_reset_token_token_hash',
      'uq_password_reset_token_user_id_class_unused',
    ]);
    const userId = await insertUser('reset@example.org');
    await insertResetToken(userId, { token_hash: hash(10), used_at: new Date() });
    await insertResetToken(userId, { token_hash: hash(11), used_at: new Date() });
    // One unused link per user and origin class: one requested by mail, one issued by admin or CLI.
    await insertResetToken(userId, { token_hash: hash(12) });
    await insertResetToken(userId, { token_hash: hash(14), origin: 'self' });
    await expect(
      insertResetToken(userId, { token_hash: hash(13), origin: 'admin' }),
    ).rejects.toThrow(/uq_password_reset_token_user_id_class_unused/);
    await expect(
      insertResetToken(userId, { token_hash: hash(15), origin: 'self' }),
    ).rejects.toThrow(/uq_password_reset_token_user_id_class_unused/);
    await expect(insertResetToken(userId, { token_hash: hash(12) })).rejects.toThrow(
      /uq_password_reset_token_token_hash/,
    );
    const other = await insertUser('other@example.org');
    await expect(insertResetToken(other, { origin: 'mail' })).rejects.toThrow(
      /ck_password_reset_token_origin/,
    );
    await expect(
      insertResetToken(other, { expires_at: new Date('2026-12-09T08:00:00Z') }),
    ).rejects.toThrow(/ck_password_reset_token_expires_after_created/);
  });

  it('removes reset tokens with their user and keeps invitations without their creator or invitee', async () => {
    const creator = await insertUser('creator@example.org');
    const invitee = await insertUser('invitee@example.org');
    const invitationId = randomUUID();
    await insertInvitation({ id: invitationId, created_by: creator, token_hash: hash(40) });
    await dataSource.query(
      `UPDATE app_invitation SET accepted_by = $1, accepted_at = now() WHERE id = $2`,
      [invitee, invitationId],
    );
    await insertResetToken(invitee, { token_hash: hash(41) });

    await dataSource.query(`DELETE FROM app_user WHERE id = ANY($1)`, [[creator, invitee]]);

    const [invitation] = await dataSource.query(
      `SELECT created_by, accepted_by, accepted_at IS NOT NULL AS accepted FROM app_invitation WHERE id = $1`,
      [invitationId],
    );
    expect(invitation).toEqual({ created_by: null, accepted_by: null, accepted: true });
    const tokens = await dataSource.query(
      `SELECT count(*)::int AS count FROM password_reset_token WHERE user_id = $1`,
      [invitee],
    );
    expect(tokens).toEqual([{ count: 0 }]);
  });
});
