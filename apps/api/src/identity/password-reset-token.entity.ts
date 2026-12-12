import { Column, Entity, PrimaryColumn } from 'typeorm';

/** Who created a reset link (data model: password_reset_token). */
export type ResetTokenOrigin = 'self' | 'admin' | 'cli';

/**
 * A one-time password reset link (ADR 0001, ADR 0012). Only the SHA-256 of the token is stored; a
 * user has at most one unused token per origin class (requested by mail, or issued by the admin
 * or the CLI).
 */
@Entity({ name: 'password_reset_token' })
export class PasswordResetToken {
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid')
  userId!: string;

  @Column('bytea')
  tokenHash!: Buffer;

  @Column('text')
  origin!: ResetTokenOrigin;

  /** The instance admin for `admin`; null for `self` and `cli`. */
  @Column('uuid', { nullable: true })
  createdBy!: string | null;

  @Column('timestamptz')
  createdAt!: Date;

  @Column('timestamptz')
  expiresAt!: Date;

  @Column('timestamptz', { nullable: true })
  usedAt!: Date | null;
}
