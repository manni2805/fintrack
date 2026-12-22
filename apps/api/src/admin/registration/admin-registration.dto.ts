import {
  REGISTRATION_MODES,
  type AdminRegistration,
  type AdminRegistrationUpdateRequest,
  type RegistrationMode,
} from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn } from 'class-validator';
import { IfPresent } from '../../http/dto-fields.js';

const MODE_DESCRIPTION =
  '`open`: anybody can create an account. `invite`: with an invitation. `closed`: nobody, except as `householdInviteSignup` says.';
const HOUSEHOLD_DESCRIPTION =
  'Whether an invitation to a household may create an account in `invite` and `closed` mode. No effect in `open`.';

/** Who can create an account (S33). */
export class AdminRegistrationDto implements AdminRegistration {
  @ApiProperty({ enum: REGISTRATION_MODES, description: MODE_DESCRIPTION })
  registrationMode!: RegistrationMode;

  @ApiProperty({ description: HOUSEHOLD_DESCRIPTION })
  householdInviteSignup!: boolean;
}

/** `PATCH /api/admin/registration`: only what changes, at least one of them. */
export class AdminRegistrationUpdateRequestDto implements AdminRegistrationUpdateRequest {
  @ApiPropertyOptional({ enum: REGISTRATION_MODES, description: MODE_DESCRIPTION })
  @IfPresent()
  @IsIn(REGISTRATION_MODES)
  registrationMode?: RegistrationMode;

  @ApiPropertyOptional({ description: HOUSEHOLD_DESCRIPTION })
  @IfPresent()
  @IsBoolean()
  householdInviteSignup?: boolean;
}
