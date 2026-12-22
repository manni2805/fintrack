import { DEFAULT_TIME_ZONE } from '@fintrack/shared';
import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * A household, the tenant of all business data (data model: household): the private household of
 * every user, or a shared household with members and invitations.
 */
@Entity({ name: 'household' })
export class Household {
  @PrimaryColumn('uuid')
  id!: string;

  /** Null for the untouched private household; the client renders a translated name. */
  @Column('text', { nullable: true })
  name!: string | null;

  @Column('boolean')
  isPrivate!: boolean;

  /** Sharing switches (ADR 0011); always true in the private household. */
  @Column('boolean', { default: true })
  shareGoals!: boolean;

  @Column('boolean', { default: true })
  shareRates!: boolean;

  @Column('boolean', { default: true })
  shareBalances!: boolean;

  @Column('boolean', { default: true })
  shareExemption!: boolean;

  /** An IANA name; decides which day is today here (ADR 0031). Read it with `todayIn()`. */
  @Column('text', { default: DEFAULT_TIME_ZONE })
  timeZone!: string;

  @Column('uuid', { nullable: true })
  createdBy!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
