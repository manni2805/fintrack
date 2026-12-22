import { type GoalCycleInfo, MAX_SAVED_CENTS } from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';

export class GoalCycleDto implements GoalCycleInfo {
  @ApiProperty({ type: 'integer', minimum: 1 })
  cycleNo!: number;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description: 'The due date the goal had in this cycle.',
  })
  dueDate!: string | null;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    maximum: MAX_SAVED_CENTS,
    description: 'The sum of the withdrawals of the cycle.',
  })
  paidOutCents!: number;

  @ApiProperty({ format: 'date', description: 'The booking date of the payout that completed it.' })
  endedOn!: string;

  @ApiProperty({
    format: 'uuid',
    description:
      'That payout. Deleting it reopens the cycle, if it is the last completed one and the current cycle has no bookings; no other booking of a completed cycle can be deleted.',
  })
  payoutBookingId!: string;

  @ApiProperty({ type: 'integer', minimum: 1, description: 'The bookings of the cycle.' })
  bookingCount!: number;
}
