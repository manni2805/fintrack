import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDataSourceOptions } from '../../src/database/data-source-options.js';
import { createTestDatabase } from './support.js';

/**
 * The table of household invitations (data model: household_invitation; ADR 0010, ADR 0012):
 * columns, constraints and the rules the database enforces itself.
 */
describe('household invitation schema', () => {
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

  const insertHousehold = async () => {
    const id = randomUUID();
    await dataSource.query(
      `INSERT INTO household (id, name, is_private) VALUES ($1, 'Wir zwei', false)`,
      [id],
    );
    return id;
  };

  let fill = 0;
  const hash = () => Buffer.alloc(32, ++fill);

  const insertInvitation = (householdId: string, values: Record<string, unknown> = {}) => {
    const row = {
      id: randomUUID(),
      email: null,
      via: 'link',
      token_hash: hash(),
      can_edit: false,
      created_by: null,
      created_at: new Date('2026-12-10T08:00:00Z'),
      expires_at: new Date('2026-12-17T08:00:00Z'),
      ...values,
    };
    return dataSource.query(
      `INSERT INTO household_invitation
         (id, household_id, email, via, token_hash, can_edit, created_by, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        row.id,
        householdId,
        row.email,
        row.via,
        row.token_hash,
        row.can_edit,
        row.created_by,
        row.created_at,
        row.expires_at,
      ],
    );
  };

  it('defines household_invitation with a unique token hash and a derived status', async () => {
    expect(await columns('household_invitation')).toEqual([
      'id uuid',
      'household_id uuid',
      'email citext null',
      'via text',
      'token_hash bytea',
      'can_edit boolean',
      'created_by uuid null',
      'created_at timestamp with time zone',
      'expires_at timestamp with time zone',
      'accepted_by uuid null',
      'accepted_at timestamp with time zone null',
      'revoked_at timestamp with time zone null',
    ]);
    expect(await constraintNames('household_invitation')).toEqual([
      'ck_household_invitation_email_matches_via',
      'ck_household_invitation_email_not_blank',
      'ck_household_invitation_expires_after_created',
      'ck_household_invitation_token_hash_length',
      'ck_household_invitation_via',
      'fk_household_invitation_accepted_by',
      'fk_household_invitation_created_by',
      'fk_household_invitation_household_id',
      'ix_household_invitation_household_id_created_at',
      'pk_household_invitation',
      'uq_household_invitation_token_hash',
    ]);
  });

  it('enforces the token hash, the kind and the expiry', async () => {
    const householdId = await insertHousehold();
    const taken = hash();
    await insertInvitation(householdId, { token_hash: taken });
    await expect(insertInvitation(householdId, { token_hash: taken })).rejects.toThrow(
      /uq_household_invitation_token_hash/,
    );
    await expect(insertInvitation(householdId, { token_hash: Buffer.alloc(16) })).rejects.toThrow(
      /ck_household_invitation_token_hash_length/,
    );
    await expect(insertInvitation(householdId, { via: 'sms' })).rejects.toThrow(
      /ck_household_invitation_via/,
    );
    await expect(
      insertInvitation(householdId, { via: 'link', email: 'lena@example.org' }),
    ).rejects.toThrow(/ck_household_invitation_email_matches_via/);
    await expect(insertInvitation(householdId, { via: 'email' })).rejects.toThrow(
      /ck_household_invitation_email_matches_via/,
    );
    await expect(insertInvitation(householdId, { via: 'email', email: '  ' })).rejects.toThrow(
      /ck_household_invitation_email_not_blank/,
    );
    await expect(
      insertInvitation(householdId, { expires_at: new Date('2026-12-10T08:00:00Z') }),
    ).rejects.toThrow(/ck_household_invitation_expires_after_created/);
    await insertInvitation(householdId, { via: 'email', email: 'Lena@Example.org' });
  });

  it('needs an existing household and goes with it', async () => {
    await expect(insertInvitation(randomUUID())).rejects.toThrow(
      /fk_household_invitation_household_id/,
    );
    const householdId = await insertHousehold();
    await insertInvitation(householdId);
    await dataSource.query('DELETE FROM household WHERE id = $1', [householdId]);
    expect(
      await dataSource.query(
        'SELECT count(*)::int AS count FROM household_invitation WHERE household_id = $1',
        [householdId],
      ),
    ).toEqual([{ count: 0 }]);
  });

  it('keeps an invitation without its creator or invitee', async () => {
    const householdId = await insertHousehold();
    const creator = await insertUser('creator@example.org');
    const invitee = await insertUser('invitee@example.org');
    const id = randomUUID();
    await insertInvitation(householdId, { id, created_by: creator });
    await dataSource.query(
      'UPDATE household_invitation SET accepted_by = $1, accepted_at = now() WHERE id = $2',
      [invitee, id],
    );

    await dataSource.query('DELETE FROM app_user WHERE id = ANY($1)', [[creator, invitee]]);

    const [invitation] = await dataSource.query(
      `SELECT created_by, accepted_by, accepted_at IS NOT NULL AS accepted
         FROM household_invitation WHERE id = $1`,
      [id],
    );
    expect(invitation).toEqual({ created_by: null, accepted_by: null, accepted: true });
  });
});
