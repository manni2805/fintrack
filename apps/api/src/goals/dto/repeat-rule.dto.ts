import {
  MAX_REPEAT_EVERY,
  REPEAT_TYPES,
  REPEAT_UNITS,
  type RepeatType,
  type RepeatUnit,
} from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** `RepeatRule` of the shared package: `every` and `unit` belong to the type `custom` only. */
export class RepeatRuleDto {
  @ApiProperty({ enum: REPEAT_TYPES })
  type!: RepeatType;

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
