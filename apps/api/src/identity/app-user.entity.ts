import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import type { StoredPassword } from '../auth/password/password-hasher.js';

/** A user of the instance (data model: app_user). Never returned to a client as it is. */
@Entity({ name: 'app_user' })
export class AppUser {
  @PrimaryColumn('uuid')
  id!: string;

  /** Display name, not a login. */
  @Column('text')
  name!: string;

  /** Stored normalised (trimmed, NFC); `citext` compares it without regard to case. */
  @Column('citext')
  email!: string;

  @Column('timestamptz', { nullable: true })
  emailVerifiedAt!: Date | null;

  /**
   * Argon2id encoded hash (PHC string with parameters and salt). Null – together with the two
   * columns below – for an account without a password: it cannot sign in with one (ADR 0024).
   */
  @Column('text', { nullable: true })
  passwordHash!: string | null;

  /** Id of the pepper the hash was made with (ADR 0012). */
  @Column('smallint', { nullable: true })
  passwordPepperId!: number | null;

  @Column('timestamptz', { nullable: true })
  passwordChangedAt!: Date | null;

  /** Since when the administrator keeps the account from being used, or null (ADR 0030). */
  @Column('timestamptz', { nullable: true })
  deactivatedAt!: Date | null;

  /** The last completed sign-in, after the second factor; only the administration shows it. */
  @Column('timestamptz', { nullable: true })
  lastSignInAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}

/** The stored password of a user, or `null` for an account without one. */
export function storedPasswordOf(
  user: Pick<AppUser, 'passwordHash' | 'passwordPepperId'>,
): StoredPassword | null {
  if (user.passwordHash === null || user.passwordPepperId === null) return null;
  return { hash: user.passwordHash, pepperId: user.passwordPepperId };
}
