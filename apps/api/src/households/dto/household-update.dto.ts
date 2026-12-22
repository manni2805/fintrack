import {
  HOUSEHOLD_NAME_MAX_LENGTH,
  type HouseholdUpdateRequest,
  TIME_ZONE_MAX_LENGTH,
} from '@fintrack/shared';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsNotEmpty, IsString } from 'class-validator';
import {
  IfPresent,
  KnownTimeZone,
  MaxCodePoints,
  OneLine,
  trimmed,
} from '../../http/dto-fields.js';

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

  @ApiPropertyOptional({
    maxLength: TIME_ZONE_MAX_LENGTH,
    example: 'Europe/Berlin',
    description:
      'The name of a time zone (IANA) that the server knows (field error TIME_ZONE_UNKNOWN), not an offset. The private household has one too. What is booked stays; from now on it decides which day is today (ADR 0031).',
  })
  @IfPresent()
  @KnownTimeZone()
  timeZone?: string;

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
