import {
  MAX_RATE_CENTS,
  MAX_RATE_END_COUNT,
  MAX_REPEAT_EVERY,
  MIN_RATE_CENTS,
  RATE_END_TYPES,
  RATE_RHYTHM_TYPES,
  RATE_STATUSES,
  REPEAT_UNITS,
  type RateEndRule,
  type RateEndType,
  type RateInfo,
  type RateRhythm,
  type RateStatus,
  type RepeatUnit,
} from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** The rhythm of a rate: `RepeatRule` of the shared package without the type `none`. */
export class RateRhythmDto {
  @ApiProperty({ enum: RATE_RHYTHM_TYPES })
  type!: RateRhythm['type'];

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: MAX_REPEAT_EVERY,
    description: 'Only with the type `custom`, and required there.',
  })
  every?: number;

  @ApiPropertyOptional({
    enum: REPEAT_UNITS,
    description: 'Only with the type `custom`, and required there.',
  })
  unit?: RepeatUnit;
}

/** When a rate ends: `date` only with the type `date`, `count` only with the type `count`. */
export class RateEndRuleDto {
  @ApiProperty({
    enum: RATE_END_TYPES,
    description:
      '`never`; `goal`: once the saved amount of the goal reaches its target; `date`: no deposit after `date`; `count`: after `count` deposits.',
  })
  type!: RateEndType;

  @ApiPropertyOptional({
    format: 'date',
    description: 'Only with the type `date`, and required there; not before the start date.',
  })
  date?: string;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: MAX_RATE_END_COUNT,
    description: 'Only with the type `count`, and required there.',
  })
  count?: number;
}

export class RateDto implements RateInfo {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  goalId!: string;

  @ApiProperty({
    type: 'integer',
    minimum: MIN_RATE_CENTS,
    maximum: MAX_RATE_CENTS,
    description: 'One deposit.',
  })
  amountCents!: number;

  @ApiProperty({ type: RateRhythmDto })
  rhythm!: RateRhythm;

  @ApiProperty({
    format: 'date',
    description: 'The first deposit; every date is counted from it.',
  })
  startDate!: string;

  @ApiProperty({ type: RateEndRuleDto })
  endRule!: RateEndRule;

  @ApiProperty({ enum: RATE_STATUSES })
  status!: RateStatus;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description: 'The day the rate ended (Europe/Berlin), `null` while it is active.',
  })
  endedAt!: string | null;

  @ApiProperty({ type: 'integer', minimum: 0, description: 'How many dates were booked.' })
  executedCount!: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    description: 'The sum of the bookings of the rate that are not deleted, in every cycle.',
  })
  bookedCents!: number;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description: 'The next deposit; `null` once the rate ended or no date is left.',
  })
  nextDate!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}
