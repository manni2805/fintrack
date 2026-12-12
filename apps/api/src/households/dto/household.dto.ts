import {
  HOUSEHOLD_NAME_MAX_LENGTH,
  type HouseholdCreateRequest,
  type HouseholdDetail,
  type HouseholdRole,
  type HouseholdSummary,
} from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

/** Trims a string; anything else is left for the validators to reject. */
export const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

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
  @MaxLength(HOUSEHOLD_NAME_MAX_LENGTH)
  name!: string;
}
