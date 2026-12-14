import type { AccountType, BankKey } from '@fintrack/shared';
import { Column, Entity, PrimaryColumn } from 'typeorm';
import { centsTransformer } from '../database/cents.transformer.js';

/**
 * An account of a household, kept by hand (data model: account). Not the account of a user, which is
 * `app_user`. Always read and write it with its `householdId` (ADR 0011).
 */
@Entity({ name: 'account' })
export class Account {
  /** A UUID v7 created on the device (ADR 0017). */
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid')
  householdId!: string;

  /**
   * The member who maintains it and may change it like an admin; null after they left the household
   * or their user account was deleted.
   */
  @Column('uuid', { nullable: true })
  ownerId!: string | null;

  @Column('text')
  name!: string;

  @Column('text')
  type!: AccountType;

  /** A bank of the catalogue; never set together with `bankName`. */
  @Column('text', { nullable: true })
  bankKey!: BankKey | null;

  @Column('text', { nullable: true })
  bankName!: string | null;

  @Column('bigint', { transformer: centsTransformer })
  balanceCents!: number;

  /** When a user last set or confirmed the balance: the basis of "Check balance". */
  @Column('timestamptz')
  balanceUpdatedAt!: Date;

  /** The last "Ignore" of "Check balance" since the balance was set. */
  @Column('timestamptz', { nullable: true })
  attentionIgnoredAt!: Date | null;

  /** Who sent the `POST`; tells a repeated request from a reused id. Never in a response. */
  @Column('uuid', { nullable: true })
  createdBy!: string | null;

  @Column('timestamptz')
  createdAt!: Date;
}
