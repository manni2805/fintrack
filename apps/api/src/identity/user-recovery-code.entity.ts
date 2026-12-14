import { Column, Entity, PrimaryColumn } from 'typeorm';

/** A recovery code of a user (data model: user_recovery_code, ADR 0024): only its SHA-256. */
@Entity({ name: 'user_recovery_code' })
export class UserRecoveryCode {
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid')
  userId!: string;

  @Column('bytea')
  codeHash!: Buffer;

  @Column('timestamptz')
  createdAt!: Date;

  @Column('timestamptz', { nullable: true })
  usedAt!: Date | null;
}
