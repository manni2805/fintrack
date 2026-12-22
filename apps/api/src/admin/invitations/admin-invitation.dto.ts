import {
  APP_INVITATION_NOTE_MAX_LENGTH,
  type AdminInvitation,
  type AdminInvitationCreateRequest,
  type CreatedAdminInvitation,
} from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString } from 'class-validator';
import { IfPresent, MaxCodePoints, NewEmail, OneLine, trimmed } from '../../http/dto-fields.js';
import { normalizeEmail } from '../../identity/email.js';

/** An open invitation (S33, B36). Its link cannot be shown again: only the hash is stored. */
export class AdminInvitationDto implements AdminInvitation {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'What the administrator wrote to recognise it; `null` without one.',
  })
  note!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The only address that can use it; `null` if everybody with the link can.',
  })
  email!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;
}

export class AdminInvitationCreateRequestDto implements AdminInvitationCreateRequest {
  @ApiPropertyOptional({
    maxLength: APP_INVITATION_NOTE_MAX_LENGTH,
    description:
      'For the administrator only, one line. Stored trimmed; empty is none. Never in the link, the preview or a log.',
  })
  @IfPresent()
  @Transform(trimmed)
  @IsString()
  @MaxCodePoints(APP_INVITATION_NOTE_MAX_LENGTH)
  @OneLine()
  note?: string;

  @ApiPropertyOptional({
    maxLength: 254,
    description:
      'Then only this address (normalised) can use the link. FinTrack sends no mail, and does not say here if the address has an account.',
  })
  @IfPresent()
  @Transform(({ value }) => normalizeEmail(value))
  @NewEmail()
  email?: string;
}

export class CreatedAdminInvitationDto implements CreatedAdminInvitation {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    description: '`APP_URL/invitation#token=…`; for one account, and only in this answer.',
  })
  link!: string;

  @ApiProperty({ format: 'date-time', description: '7 days from now.' })
  expiresAt!: string;
}
