import {
  MAX_REPEAT_EVERY,
  REPEAT_TYPES,
  REPEAT_UNITS,
  type RepeatRule,
  type RepeatType,
  type RepeatUnit,
} from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, Max, Min, ValidateBy, ValidateIf } from 'class-validator';

const isCustom = ({ type }: RepeatRuleDto) => type === 'custom';

/**
 * A field that exists only in a custom rule: required there, and refused with any other type with the
 * same code as a field that does not exist, `UNKNOWN_FIELD`.
 */
const InCustomRule = (): PropertyDecorator => (target, property) => {
  ValidateIf((rule: RepeatRuleDto, value) => isCustom(rule) || value !== undefined)(
    target,
    property,
  );
  ValidateBy({
    name: 'unknownField',
    validator: {
      validate: (_value, args) => isCustom(args?.object as RepeatRuleDto),
      defaultMessage: () => '$property belongs to the type custom only',
    },
  })(target, property);
};

/** `RepeatRule` of the shared package: `every` and `unit` belong to the type `custom` only. */
export class RepeatRuleDto {
  @ApiProperty({ enum: REPEAT_TYPES })
  @IsIn(REPEAT_TYPES)
  type!: RepeatType;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: MAX_REPEAT_EVERY,
    description: 'Only with the type `custom`, and required there.',
  })
  @InCustomRule()
  @IsInt()
  @Min(1)
  @Max(MAX_REPEAT_EVERY)
  every?: number;

  @ApiPropertyOptional({
    enum: REPEAT_UNITS,
    description: 'Only with the type `custom`, and required there.',
  })
  @InCustomRule()
  @IsIn(REPEAT_UNITS)
  unit?: RepeatUnit;
}

/** The rule as it is stored and compared: a plain object with the fields of its type only. */
export const plainRepeatRule = (rule: RepeatRule): RepeatRule =>
  rule.type === 'custom'
    ? { type: rule.type, every: rule.every, unit: rule.unit }
    : { type: rule.type };
