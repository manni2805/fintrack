import { Column, Entity, PrimaryColumn } from 'typeorm';

/** How the user of a session signed in; the OpenID Connect slice adds `oidc` (ADR 0024). */
export type AuthMethod = 'password';

/** What a pending sign-in still needs: a code, or setting up an authenticator first (ADR 0024). */
export type PendingPurpose = 'verify' | 'enrol';

/**
 * A server-side session (ADR 0012). `userId` null is an anonymous pre-session that only carries
 * the CSRF token for the sign-in and setup forms, or a pending sign-in (ADR 0024). Only hashes of the tokens are stored.
 */
@Entity({ name: 'user_session' })
export class UserSession {
  /** Internal id; never sent to a client. */
  @PrimaryColumn('uuid')
  id!: string;

  /** Random UUID v4, the only id a client ever sees (session list). */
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

  /** Last time the user typed their password in this session (sign-in, sign-up, password change). */
  @Column('timestamptz', { nullable: true })
  reauthenticatedAt?: Date | null;

  /** The shortened `User-Agent` of a signed-in session, for the session list; null for pre-sessions. */
  @Column('text', { nullable: true })
  userAgent?: string | null;

  /** How the user signed in; null exactly for pre-sessions. */
  @Column('text', { nullable: true })
  authMethod!: AuthMethod | null;

  /** When the second factor was checked for this sign-in; null without one. */
  @Column('timestamptz', { nullable: true })
  mfaVerifiedAt!: Date | null;

  /**
   * The user whose password was right but whose second factor is missing. Only the MFA endpoints
   * read it; `userId` is null then, so the browser is signed out everywhere else.
   */
  @Column('uuid', { nullable: true })
  pendingUserId!: string | null;

  @Column('text', { nullable: true })
  pendingPurpose!: PendingPurpose | null;

  /** Codes tried with this pending sign-in. */
  @Column('smallint', { default: 0 })
  pendingAttempts!: number;
}
