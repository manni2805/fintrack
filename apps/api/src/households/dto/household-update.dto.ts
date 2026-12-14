import { HOUSEHOLD_NAME_MAX_LENGTH, type HouseholdUpdateRequest } from '@fintrack/shared';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsNotEmpty, IsString } from 'class-validator';
import { IfPresent, MaxCodePoints, OneLine, trimmed } from '../../http/dto-fields.js';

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
  @MaxCodePoints(HOUSEHOLD_NAME_MAX_LENGTH)
  @OneLine()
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
