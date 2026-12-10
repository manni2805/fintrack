import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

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

  /** Argon2id encoded hash (PHC string with parameters and salt). */
  @Column('text')
  passwordHash!: string;

  /** Id of the pepper the hash was made with (ADR 0012). */
  @Column('smallint')
  passwordPepperId!: number;

  @Column('timestamptz')
  passwordChangedAt!: Date;

  @Column('boolean', { default: false })
  isInstanceAdmin!: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
