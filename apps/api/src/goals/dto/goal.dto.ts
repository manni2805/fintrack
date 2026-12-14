import {
  GOAL_ICONS,
  GOAL_NAME_MAX_LENGTH,
  type GoalIcon,
  type GoalInfo,
  MAX_GOAL_TARGET_CENTS,
  MIN_GOAL_TARGET_CENTS,
  type RepeatRule,
} from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';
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

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}
