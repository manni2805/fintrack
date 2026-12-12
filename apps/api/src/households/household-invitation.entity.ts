import { Column, Entity, PrimaryColumn } from 'typeorm';

/** How a household invitation reaches the invitee (data model: household_invitation.via). */
export type HouseholdInvitationVia = 'email' | 'link';

/**
 * An invitation into a shared household (data model: household_invitation). Only the SHA-256 of
 * the token is stored. The status is derived: revoked → accepted → expired → pending.
 */
@Entity({ name: 'household_invitation' })
export class HouseholdInvitation {
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid')
  householdId!: string;

  /** Bound to this address for `via = 'email'`; null for a link. */
  @Column('citext', { nullable: true })
  email!: string | null;

  @Column('text')
  via!: HouseholdInvitationVia;

  @Column('bytea')
  tokenHash!: Buffer;

  /** The permission the invitee gets on acceptance. */
  @Column('boolean')
  canEdit!: boolean;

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
