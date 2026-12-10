import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * An invitation to create an account in registration mode `invite` (ADR 0010, data model:
 * app_invitation). Only the SHA-256 of the token is stored. The status is derived: revoked →
 * accepted → expired → pending.
 */
@Entity({ name: 'app_invitation' })
export class AppInvitation {
  @PrimaryColumn('uuid')
  id!: string;

  /** Bound to this address (normalised, compared without regard to case); null for a link. */
  @Column('citext', { nullable: true })
  email!: string | null;

  @Column('bytea')
  tokenHash!: Buffer;

  @Column('uuid', { nullable: true })
  createdBy!: string | null;

  @Column('timestamptz')
  createdAt!: Date;

  @Column('timestamptz')
  expiresAt!: Date;

  @Column('uuid', { nullable: true })
  acceptedBy!: string | null;

  @Column('timestamptz', { nullable: true })
  acceptedAt!: Date | null;

  @Column('timestamptz', { nullable: true })
  revokedAt!: Date | null;
}
