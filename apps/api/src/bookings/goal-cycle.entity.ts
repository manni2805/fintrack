import { Column, Entity, PrimaryColumn } from 'typeorm';
import { centsTransformer } from '../database/cents.transformer.js';

/**
 * A completed cycle of a repeating savings goal (data model: goal_cycle). Always read and write it
 * with its `householdId` (ADR 0011).
 */
@Entity({ name: 'goal_cycle' })
export class GoalCycle {
  @PrimaryColumn('uuid')
  goalId!: string;

  @PrimaryColumn('int')
  cycleNo!: number;

  @Column('uuid')
  householdId!: string;

  /** The due date of the goal in this cycle, `YYYY-MM-DD`. */
  @Column('date', { nullable: true })
  dueDate!: string | null;

  /** The sum of all withdrawals of the cycle. */
  @Column('bigint', { transformer: centsTransformer })
  paidOutCents!: number;

  /** The booking date of the withdrawal that completed the cycle. */
  @Column('date')
  endedOn!: string;

  /** The withdrawal that completed the cycle. */
  @Column('uuid')
  payoutBookingId!: string;
}
