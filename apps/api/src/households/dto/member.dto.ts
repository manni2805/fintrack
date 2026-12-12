import type { HouseholdMemberInfo, HouseholdRole, MemberUpdateRequest } from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsUUID, ValidateIf } from 'class-validator';

const ROLES: HouseholdRole[] = ['admin', 'member'];

/** Validate only when the field is present; unlike `@IsOptional()` a `null` is still rejected. */
const IfPresent = () => ValidateIf((_object: object, value: unknown) => value !== undefined);

export class HouseholdMemberDto implements HouseholdMemberInfo {
  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty({ description: 'Display name.' })
  name!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Only for admins of the household (B22); `null` for everyone else.',
  })
  email!: string | null;

  @ApiProperty({ enum: ['admin', 'member'] })
  role!: HouseholdRole;

  @ApiProperty()
  canEdit!: boolean;

  @ApiProperty({ format: 'date-time' })
  joinedAt!: string;
}

/** `PATCH /api/households/:hid/members/:userId` (B22): only the fields to change. */
export class MemberUpdateRequestDto implements MemberUpdateRequest {
  @ApiPropertyOptional({
    enum: ROLES,
    description:
      '`admin` makes the member a manager; the last admin cannot be demoted (409 LAST_ADMIN).',
  })
  @IfPresent()
  @IsIn(ROLES)
  role?: HouseholdRole;

  @ApiPropertyOptional({ description: 'Whether the member may change goals, rates and balances.' })
  @IfPresent()
  @IsBoolean()
  canEdit?: boolean;
}

/** Path of the member routes; `hid` is checked by the household guard first. */
export class MemberParamsDto {
  @IsUUID()
  hid!: string;

  @IsUUID()
  userId!: string;
}
