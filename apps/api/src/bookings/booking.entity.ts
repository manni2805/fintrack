import type { BookingSource, BookingType } from '@fintrack/shared';
import { Column, Entity, PrimaryColumn } from 'typeorm';
import { centsTransformer } from '../database/cents.transformer.js';

/**
 * A deposit into a savings goal or a withdrawal from it (data model: booking). Always read and write
 * it with its `householdId` (ADR 0011).
 */
@Entity({ name: 'booking' })
export class Booking {
  /** A UUID v7 created on the device (ADR 0017). */
  @PrimaryColumn('uuid')
  id!: string;

  @Column('uuid')
  householdId!: string;

  /** A savings goal of the same household. */
  @Column('uuid')
  goalId!: string;

  /** The cycle of the goal it belongs to; only the current one counts for the saved amount. */
  @Column('int')
  cycleNo!: number;

  @Column('text')
  type!: BookingType;

  /** Always positive; the direction is in `type`. */
  @Column('bigint', { transformer: centsTransformer })
  amountCents!: number;

  /** `YYYY-MM-DD`, never a `Date`. */
  @Column('date')
  bookingDate!: string;

  @Column('text', { nullable: true })
  note!: string | null;

  /** Who sent the `POST`; null once they deleted their account. Only the name is in a response. */
  @Column('uuid', { nullable: true })
  createdBy!: string | null;

  @Column('timestamptz')
  createdAt!: Date;

  @Column('timestamptz', { nullable: true })
  editedAt!: Date | null;

  /** Deleted, but “Undo” may still restore it. Every other read and sum ignores such a booking. */
  @Column('timestamptz', { nullable: true })
  deletedAt!: Date | null;

  /** `rate` for a deposit that a savings rate made; it stays so after any edit. */
  @Column('text', { default: 'manual' })
  source!: BookingSource;

  /** The savings rate that made it; null when made by hand or once the rate is deleted. */
  @Column('uuid', { nullable: true })
  rateId!: string | null;
}
