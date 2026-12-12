import { HOUSEHOLD_NAME_MAX_LENGTH, type HouseholdUpdateRequest } from '@fintrack/shared';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';
import { trimmed } from './household.dto.js';

/** Validate only when the field is present; unlike `@IsOptional()` a `null` is still rejected. */
const IfPresent = () => ValidateIf((_object: object, value: unknown) => value !== undefined);

/** `PATCH /api/households/:hid` (B19, S13): only the fields to change. */
export class HouseholdUpdateRequestDto implements HouseholdUpdateRequest {
  @ApiPropertyOptional({
    maxLength: HOUSEHOLD_NAME_MAX_LENGTH,
    description:
      'Stored trimmed; must differ (without regard to case) from the names of the admin’s other households (field error HOUSEHOLD_NAME_TAKEN). The private household can be renamed too.',
  })
  @IfPresent()
  @Transform(trimmed)
  @IsString()
  @IsNotEmpty()
  @MaxLength(HOUSEHOLD_NAME_MAX_LENGTH)
  name?: string;

  @ApiPropertyOptional({ description: 'Not in the private household (403 FORBIDDEN).' })
  @IfPresent()
  @IsBoolean()
  shareGoals?: boolean;

  @ApiPropertyOptional({ description: 'Not in the private household (403 FORBIDDEN).' })
  @IfPresent()
  @IsBoolean()
  shareRates?: boolean;

  @ApiPropertyOptional({ description: 'Not in the private household (403 FORBIDDEN).' })
  @IfPresent()
  @IsBoolean()
  shareBalances?: boolean;

  @ApiPropertyOptional({ description: 'Not in the private household (403 FORBIDDEN).' })
  @IfPresent()
  @IsBoolean()
  shareExemption?: boolean;
}
