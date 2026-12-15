import {
  GOAL_ICONS,
  GOAL_NAME_MAX_LENGTH,
  type GoalCreateRequest,
  type GoalIcon,
  type GoalInfo,
  type GoalUpdateRequest,
  MAX_GOAL_TARGET_CENTS,
  MAX_SAVED_CENTS,
  MIN_GOAL_TARGET_CENTS,
  type RepeatRule,
} from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { CalendarDate, IfPresent, MaxCodePoints, OneLine, trimmed } from '../../http/dto-fields.js';
import { GoalRatesSummaryDto } from './goal-rates.dto.js';
import { RepeatRuleDto } from './repeat-rule.dto.js';

export class GoalDto implements GoalInfo {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  householdId!: string;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'The account that holds the money; `null` for a member who can see the goals but not the accounts.',
  })
  accountId!: string | null;

  @ApiProperty({ maxLength: GOAL_NAME_MAX_LENGTH })
  name!: string;

  @ApiProperty({ enum: GOAL_ICONS })
  icon!: GoalIcon;

  @ApiProperty({
    type: 'integer',
    minimum: MIN_GOAL_TARGET_CENTS,
    maximum: MAX_GOAL_TARGET_CENTS,
  })
  targetCents!: number;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description: '`null` for a goal without a target date; it can be in the past.',
  })
  dueDate!: string | null;

  @ApiProperty({ type: RepeatRuleDto })
  repeatRule!: RepeatRule;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    description: 'The current cycle. A repeating goal starts the next one after its payout.',
  })
  cycleNo!: number;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    maximum: MAX_SAVED_CENTS,
    description:
      'The deposits minus the withdrawals of the current cycle. Whether the goal is reached is `savedCents >= targetCents` (`goalProgress()` in the shared package).',
  })
  savedCents!: number;

  @ApiProperty({
    type: GoalRatesSummaryDto,
    nullable: true,
    description:
      'The savings rates of the goal; `null` for a member who cannot see the rates (`shareRates` is off).',
  })
  rates!: GoalRatesSummaryDto | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class GoalCreateRequestDto implements GoalCreateRequest {
  @ApiProperty({
    format: 'uuid',
    description:
      'A UUID v7 created on the device, its time at most 24 hours away from the time of the server (field error CLIENT_ID_OUT_OF_WINDOW).',
  })
  @IsUUID('7')
  id!: string;

  @ApiProperty({
    minLength: 1,
    maxLength: GOAL_NAME_MAX_LENGTH,
    description:
      'Stored trimmed; unique in the household without regard to case (field error GOAL_NAME_TAKEN).',
  })
  @Transform(trimmed)
  @IsString()
  @IsNotEmpty()
  @MaxCodePoints(GOAL_NAME_MAX_LENGTH)
  @OneLine()
  name!: string;

  @ApiProperty({ enum: GOAL_ICONS })
  @IsIn(GOAL_ICONS)
  icon!: GoalIcon;

  @ApiProperty({
    format: 'uuid',
    description:
      'An account of the household that the user can see; any other one is the field error ACCOUNT_UNKNOWN.',
  })
  @IsUUID()
  accountId!: string;

  @ApiProperty({
    type: 'integer',
    minimum: MIN_GOAL_TARGET_CENTS,
    maximum: MAX_GOAL_TARGET_CENTS,
  })
  @IsInt()
  @Min(MIN_GOAL_TARGET_CENTS)
  @Max(MAX_GOAL_TARGET_CENTS)
  targetCents!: number;

  @ApiPropertyOptional({
    type: String,
    format: 'date',
    nullable: true,
    description: 'From 2000-01-01 to 2199-12-31, also in the past; `null` for no target date.',
  })
  @IsOptional()
  @CalendarDate()
  dueDate?: string | null;

  @ApiPropertyOptional({ type: RepeatRuleDto, description: 'Default `{ "type": "none" }`.' })
  @IfPresent()
  @IsObject()
  @ValidateNested()
  @Type(() => RepeatRuleDto)
  repeatRule?: RepeatRule;
}

/**
 * `PATCH /api/goals/:id`: only the fields to change, with the same rules as for a new goal. `null` is
 * refused except for the due date, where it removes the date.
 */
export class GoalUpdateRequestDto
  extends PartialType(OmitType(GoalCreateRequestDto, ['id'] as const), {
    skipNullProperties: false,
  })
  implements GoalUpdateRequest {}
