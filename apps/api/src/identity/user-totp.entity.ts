import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * The authenticator of a user (data model: user_totp, ADR 0024). Secrets are encrypted
 * (`TotpSecretCipher`); this row is never returned to a client.
 */
@Entity({ name: 'user_totp' })
export class UserTotp {
  @PrimaryColumn('uuid')
  userId!: string;

  @Column('bytea')
  secret!: Buffer;

  @Column('smallint')
  secretPepperId!: number;

  @Column('timestamptz')
  createdAt!: Date;

  /** The first right code; null means it does not count as a second factor yet. */
  @Column('timestamptz', { nullable: true })
  confirmedAt!: Date | null;

  /** The last accepted 30-second step: this one and older ones are refused. */
  @Column('integer', { nullable: true })
  lastStep!: number | null;

  /** A new authenticator that takes over with its first right code. */
  @Column('bytea', { nullable: true })
  replacementSecret!: Buffer | null;

  @Column('smallint', { nullable: true })
  replacementPepperId!: number | null;

  @Column('timestamptz', { nullable: true })
  replacementCreatedAt!: Date | null;
}
