import {
  HOUSEHOLD_INVITATION_STATUSES,
  type CreatedHouseholdInvitation,
  type HouseholdInvitationCreateRequest,
  type HouseholdInvitationInfo,
  type HouseholdInvitationPage,
  type HouseholdInvitationStatus,
} from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsUUID, Max, Min } from 'class-validator';
import { IfPresent, MAX_PAGE, NewEmail } from '../../http/dto-fields.js';
import { normalizeEmail } from '../../identity/email.js';

export class HouseholdInvitationDto implements HouseholdInvitationInfo {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: ['email', 'link'] })
  via!: 'email' | 'link';

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The invited address of an e-mail invitation; `null` for a link.',
  })
  email!: string | null;

  @ApiProperty({
    enum: HOUSEHOLD_INVITATION_STATUSES,
    description: 'Derived: revoked → accepted → expired → pending.',
  })
  status!: HouseholdInvitationStatus;

  @ApiProperty({ description: 'The permission the invitee gets.' })
  canEdit!: boolean;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time', description: 'Renewing sets it to 7 days from then.' })
  expiresAt!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Display name of the admin who invited; `null` after their account was deleted.',
  })
  invitedByName!: string | null;
}

export class CreatedHouseholdInvitationDto
  extends HouseholdInvitationDto
  implements CreatedHouseholdInvitation
{
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      '`APP_URL/invitation#token=…` of a link invitation, returned only in this response; only the hash of the token is stored. `null` for an e-mail invitation: its link is only mailed.',
  })
  link!: string | null;
}

export class HouseholdInvitationPageDto implements HouseholdInvitationPage {
  @ApiProperty({ type: [HouseholdInvitationDto] })
  items!: HouseholdInvitationDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  pageSize!: number;

  @ApiProperty({
    description:
      'Whether somebody without an account may create one with a household invitation of this instance, as `signupAllowed` of the preview says.',
  })
  signupAllowed!: boolean;
}

export class HouseholdInvitationCreateRequestDto implements HouseholdInvitationCreateRequest {
  @ApiProperty({ description: 'The permission the invitee gets on acceptance.' })
  @IsBoolean()
  canEdit!: boolean;

  @ApiPropertyOptional({
    maxLength: 254,
    description:
      'Invite by e-mail: bound to this address (normalised) and mailed to it. Only with SMTP; otherwise 400 with the field error `email: MAIL_DISABLED`. Omit it for a link invitation.',
  })
  @IfPresent()
  @Transform(({ value }) => normalizeEmail(value))
  @NewEmail()
  email?: string;
}

export class InvitationListQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: MAX_PAGE, default: 1 })
  @IfPresent()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 10 })
  @IfPresent()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class InvitationParamsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  hid!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;
}
