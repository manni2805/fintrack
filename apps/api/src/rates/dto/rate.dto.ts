import {
  type GoalEvent,
  MAX_RATE_CENTS,
  MAX_RATE_END_COUNT,
  MIN_RATE_CENTS,
  RATE_END_TYPES,
  RATE_RHYTHM_TYPES,
  RATE_STATUSES,
  type RateCreateRequest,
  type RateEndRule,
  type RateEndType,
  type RateInfo,
  type RateRhythm,
  type RateStatus,
  type RateUpdateRequest,
  type RateWriteResponse,
} from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsObject,
  IsUUID,
  Max,
  Min,
  ValidateBy,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { GoalEventDto } from '../../bookings/dto/booking-write.dto.js';
import { GoalDto } from '../../goals/dto/goal.dto.js';
import { RepeatRuleDto } from '../../goals/dto/repeat-rule.dto.js';
import { CalendarDate, IfPresent } from '../../http/dto-fields.js';

/** The rhythm of a rate: `RepeatRule` of the shared package without the type `none`. */
export class RateRhythmDto extends RepeatRuleDto {
  @ApiProperty({ enum: RATE_RHYTHM_TYPES })
  @IsIn(RATE_RHYTHM_TYPES)
  declare type: RateRhythm['type'];
}

/**
 * A field of the end rule that belongs to one type: required there, and refused with any other type
 * with the same code as a field that does not exist, `UNKNOWN_FIELD`.
 */
const OnlyWithType =
  (type: RateEndType): PropertyDecorator =>
  (target, property) => {
    const isType = (rule: RateEndRuleDto) => rule.type === type;
    ValidateIf((rule: RateEndRuleDto, value) => isType(rule) || value !== undefined)(
      target,
      property,
    );
    ValidateBy({
      name: 'unknownField',
      validator: {
        validate: (_value, args) => isType(args?.object as RateEndRuleDto),
        defaultMessage: () => `$property belongs to the type ${type} only`,
      },
    })(target, property);
  };

/** When a rate ends: `date` only with the type `date`, `count` only with the type `count`. */
export class RateEndRuleDto {
  @ApiProperty({
    enum: RATE_END_TYPES,
    description:
      '`never`; `goal`: once the saved amount of the goal reaches its target; `date`: no deposit after `date`; `count`: after `count` deposits.',
  })
  @IsIn(RATE_END_TYPES)
  type!: RateEndType;

  @ApiPropertyOptional({
    format: 'date',
    description:
      'Only with the type `date`, and required there; not before the start date (field error END_BEFORE_START).',
  })
  @OnlyWithType('date')
  @CalendarDate()
  date?: string;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: MAX_RATE_END_COUNT,
    description:
      'Only with the type `count`, and required there. When editing, not below `executedCount` (field error COUNT_BELOW_EXECUTED); equal to it ends the rate.',
  })
  @OnlyWithType('count')
  @IsInt()
  @Min(1)
  @Max(MAX_RATE_END_COUNT)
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
    description:
      'The day the rate ended, in the time zone of the household, `null` while it is active.',
  })
  endedAt!: string | null;

  @ApiProperty({ type: 'integer', minimum: 0, description: 'How many dates were booked.' })
  executedCount!: number;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description:
      'The last due date the server booked, `null` before the first one. It stays when that booking is moved, edited or deleted, and when the rate ends; no date up to it is booked again.',
  })
  lastRunOn!: string | null;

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

export class RateCreateRequestDto implements RateCreateRequest {
  @ApiProperty({
    format: 'uuid',
    description:
      'A UUID v7 created on the device, its time at most 24 hours away from the time of the server (field error CLIENT_ID_OUT_OF_WINDOW).',
  })
  @IsUUID('7')
  id!: string;

  @ApiProperty({ type: 'integer', minimum: MIN_RATE_CENTS, maximum: MAX_RATE_CENTS })
  @IsInt()
  @Min(MIN_RATE_CENTS)
  @Max(MAX_RATE_CENTS)
  amountCents!: number;

  @ApiProperty({ type: RateRhythmDto })
  @IsObject()
  @ValidateNested()
  @Type(() => RateRhythmDto)
  rhythm!: RateRhythm;

  @ApiProperty({
    format: 'date',
    description:
      'Today or later in the time zone of the household (field error DATE_IN_PAST), up to 2199-12-31. A start date of today is booked at once.',
  })
  @CalendarDate()
  startDate!: string;

  @ApiPropertyOptional({ type: RateEndRuleDto, description: 'Default `{ "type": "never" }`.' })
  @IfPresent()
  @IsObject()
  @ValidateNested()
  @Type(() => RateEndRuleDto)
  endRule?: RateEndRule;
}

export class RateWriteResponseDto implements RateWriteResponse {
  @ApiProperty({ type: RateDto })
  rate!: RateDto;

  @ApiProperty({ type: [GoalDto], description: 'The goal of the rate as it is now.' })
  goals!: GoalDto[];

  @ApiProperty({
    type: [GoalEventDto],
    description: 'What the deposits booked by this write did to the goal (`goalReached`).',
  })
  events!: GoalEvent[];
}

/** The rhythm as it is stored and compared: a plain object with the fields of its type only. */
export const plainRhythm = (rhythm: RateRhythm): RateRhythm =>
  rhythm.type === 'custom'
    ? { type: rhythm.type, every: rhythm.every, unit: rhythm.unit }
    : { type: rhythm.type };

/** The end rule as it is stored and compared. */
export const plainEndRule = (rule: RateEndRule): RateEndRule => {
  switch (rule.type) {
    case 'date':
      return { type: rule.type, date: rule.date };
    case 'count':
      return { type: rule.type, count: rule.count };
    default:
      return { type: rule.type };
  }
};

/**
 * `PATCH /api/rates/:id`: only the fields to change, with the rules of a new rate; `null` is refused.
 * A start date that is sent and differs from the stored one is today or later.
 */
export class RateUpdateRequestDto
  extends PartialType(OmitType(RateCreateRequestDto, ['id'] as const), {
    skipNullProperties: false,
  })
  implements RateUpdateRequest {}
