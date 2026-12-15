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

  @ApiProperty({ type: 'integer', minimum: 1, description: 'The bookings of the cycle.' })
  bookingCount!: number;
}
