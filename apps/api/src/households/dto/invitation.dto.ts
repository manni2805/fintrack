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
import {
  IsBoolean,
  IsEmail,
  IsInt,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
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
  @ValidateIf((_object: object, value: unknown) => value !== undefined)
  @Transform(({ value }) => normalizeEmail(value))
  @IsString()
  @IsEmail()
  @MaxLength(254)
  email?: string;
}

export class InvitationListQueryDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @ValidateIf((_object: object, value: unknown) => value !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 10 })
  @ValidateIf((_object: object, value: unknown) => value !== undefined)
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
