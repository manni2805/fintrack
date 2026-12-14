import type { GoalIcon, RepeatRule } from '@fintrack/shared';
import { Column, Entity, PrimaryColumn } from 'typeorm';
import { centsTransformer } from '../database/cents.transformer.js';

/**
 * A savings goal of a household (data model: goal). Always read and write it with its `householdId`
 * (ADR 0011).
 */
@Entity({ name: 'goal' })
export class Goal {
  /** A UUID v7 created on the device (ADR 0017). */
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid')
  householdId!: string;

  /** The account of the same household that holds the money. Not every reader may know it. */
  @Column('uuid')
  accountId!: string;

  @Column('text')
  name!: string;

  @Column('text')
  icon!: GoalIcon;

  @Column('bigint', { transformer: centsTransformer })
  targetCents!: number;

  /**
   * The due date of the current cycle: `YYYY-MM-DD`, never a `Date`; null for a goal without a target
   * date. Every payout moves it on.
   */
  @Column('date', { nullable: true })
  dueDate!: string | null;

  /** The due date as the user last chose it; the next ones are counted from it. Never in a response. */
  @Column('date', { nullable: true })
  dueAnchor!: string | null;

  @Column('jsonb')
  repeatRule!: RepeatRule;

  /** The current cycle, from 1. Every payout of a repeating goal starts the next one. */
  @Column('int', { default: 1 })
  cycleNo!: number;

  /** The cycle in which the user last chose the due date or the rhythm. Never in a response. */
  @Column('int', { default: 1 })
  dueChosenCycleNo!: number;

  /** Who sent the `POST`; tells a repeated request from a reused id. Never in a response. */
  @Column('uuid', { nullable: true })
  createdBy!: string | null;

  @Column('timestamptz')
  createdAt!: Date;
}
