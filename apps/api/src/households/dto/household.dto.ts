import {
  HOUSEHOLD_NAME_MAX_LENGTH,
  type HouseholdCreateRequest,
  type HouseholdDetail,
  type HouseholdRole,
  type HouseholdSummary,
} from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString } from 'class-validator';
import { MaxCodePoints, OneLine, trimmed } from '../../http/dto-fields.js';

export class HouseholdSummaryDto implements HouseholdSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    maxLength: HOUSEHOLD_NAME_MAX_LENGTH,
    description: '`null` for the untouched private household: show its translated name.',
  })
  name!: string | null;

  @ApiProperty()
  isPrivate!: boolean;

  @ApiProperty({ enum: ['admin', 'member'], description: 'The role of the signed-in user.' })
  role!: HouseholdRole;

  @ApiProperty({ description: 'The permission of the signed-in user.' })
  canEdit!: boolean;

  @ApiProperty({ minimum: 1 })
  memberCount!: number;

  @ApiProperty({
    example: 'Europe/Berlin',
    description:
      'The name of a time zone (IANA). It decides which day is today in the household: savings rates, reminders, months (ADR 0032).',
  })
  timeZone!: string;
}

export class HouseholdDetailDto extends HouseholdSummaryDto implements HouseholdDetail {
  @ApiProperty({ description: 'Sharing switch; always true in the private household.' })
  shareGoals!: boolean;

  @ApiProperty({ description: 'Sharing switch; always true in the private household.' })
  shareRates!: boolean;

  @ApiProperty({ description: 'Sharing switch; always true in the private household.' })
  shareBalances!: boolean;

  @ApiProperty({
    description:
      'Shows exemption data members shared into the household – for admins too; always true in the private household.',
  })
  shareExemption!: boolean;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class HouseholdCreateRequestDto implements HouseholdCreateRequest {
  @ApiProperty({
    maxLength: HOUSEHOLD_NAME_MAX_LENGTH,
    description:
      'Stored trimmed; must differ (without regard to case) from the names of the user’s other households (field error HOUSEHOLD_NAME_TAKEN).',
  })
  @Transform(trimmed)
  @IsString()
  @IsNotEmpty()
  @MaxCodePoints(HOUSEHOLD_NAME_MAX_LENGTH)
  @OneLine()
  name!: string;
}
