import type { BankKey } from '@fintrack/shared';
import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * A bank logo that a household has uploaded (data model: bank_logo). Always read and write it with
 * its `householdId` (ADR 0011).
 */
@Entity({ name: 'bank_logo' })
export class BankLogo {
  @PrimaryColumn('uuid')
  householdId!: string;

  @PrimaryColumn('text')
  bankKey!: BankKey;

  /** The PNG the API has drawn, never the uploaded file. */
  @Column('bytea')
  image!: Buffer;

  /** Random, new with every upload. */
  @Column('uuid')
  version!: string;

  /** Who uploaded it; null after their user account was deleted. Never in a response. */
  @Column('uuid', { nullable: true })
  uploadedBy!: string | null;

  @Column('timestamptz')
  uploadedAt!: Date;
}
