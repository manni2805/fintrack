import {
  type GoalRatesSummary,
  MAX_RATE_CENTS,
  MIN_RATE_CENTS,
  RATES_PER_GOAL,
  type RateRhythm,
} from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';
import { RepeatRuleDto } from './repeat-rule.dto.js';

export class GoalSingleRateDto {
  @ApiProperty({ type: 'integer', minimum: MIN_RATE_CENTS, maximum: MAX_RATE_CENTS })
  amountCents!: number;

  @ApiProperty({ type: RepeatRuleDto, description: 'Never of the type `none`.' })
  rhythm!: RateRhythm;
}

export class GoalRatesSummaryDto implements GoalRatesSummary {
  @ApiProperty({ type: 'integer', minimum: 0, maximum: RATES_PER_GOAL })
  activeCount!: number;

  @ApiProperty({
    type: GoalSingleRateDto,
    nullable: true,
    description: 'The only active rate; `null` unless exactly one is active.',
  })
  single!: GoalSingleRateDto | null;
}
