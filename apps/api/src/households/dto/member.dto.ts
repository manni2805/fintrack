import type { HouseholdMemberInfo, HouseholdRole } from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';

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
