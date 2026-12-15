import type { RateEndRule, RateRhythm, RateStatus } from '@fintrack/shared';
import { Column, Entity, PrimaryColumn } from 'typeorm';
import { centsTransformer } from '../database/cents.transformer.js';

/**
 * A savings rate of a goal (data model: rate): a deposit of `amountCents` on every date of its
 * rhythm from `startDate`, booked by the server. Always read and write it with its `householdId`
 * (ADR 0011).
 */
@Entity({ name: 'rate' })
export class Rate {
  /** A UUID v7 created on the device (ADR 0017). */
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid')
  householdId!: string;

  /** A savings goal of the same household. */
  @Column('uuid')
  goalId!: string;

  @Column('bigint', { transformer: centsTransformer })
  amountCents!: number;

  @Column('jsonb')
  rhythm!: RateRhythm;

  /** `YYYY-MM-DD`: the first date; every date is `startDate` + k × rhythm. */
  @Column('date')
  startDate!: string;

  @Column('jsonb')
  endRule!: RateEndRule;

  /** How many dates were booked; server-owned. */
  @Column('int', { default: 0 })
  executedCount!: number;

  /** The last date that was booked or passed; the next one is after it. Null before the first. */
  @Column('date', { nullable: true })
  lastRunOn!: string | null;

  @Column('text', { default: 'active' })
  status!: RateStatus;

  /** The day the rate ended (today in Europe/Berlin then); null while it is active. */
  @Column('date', { nullable: true })
  endedAt!: string | null;

  /** Who sent the `POST`; the bookings of the rate are theirs. Null once they deleted the account. */
  @Column('uuid', { nullable: true })
  createdBy!: string | null;

  @Column('timestamptz')
  createdAt!: Date;
}
