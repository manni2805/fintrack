import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * A server-side session (ADR 0012). `userId` null is an anonymous pre-session that only carries
 * the CSRF token for the sign-in and setup forms. Only hashes of the tokens are stored.
 */
@Entity({ name: 'user_session' })
export class UserSession {
  /** Internal id; never sent to a client. */
  @PrimaryColumn('uuid')
  id!: string;

  /** Random UUID v4, the only id a client ever sees (session list, later). */
  @Column('uuid')
  publicId!: string;

  @Column('uuid', { nullable: true })
  userId!: string | null;

  /** SHA-256 of the cookie value. */
  @Column('bytea')
  tokenHash!: Buffer;

  /** SHA-256 of the synchronizer token. */
  @Column('bytea')
  csrfTokenHash!: Buffer;

  @Column('timestamptz')
  createdAt!: Date;

  @Column('timestamptz')
  lastSeenAt!: Date;

  @Column('timestamptz')
  idleExpiresAt!: Date;

  @Column('timestamptz')
  absoluteExpiresAt!: Date;
}
