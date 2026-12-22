import {
  ADMIN_LOG_GROUPS,
  type AdminLogAction,
  type AdminLogChanges,
  type AdminLogEntry,
  type AdminLogGroup,
  type AdminLogPage,
  type AdminLogPerson,
  REGISTRATION_MODES,
  type RegistrationMode,
} from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsUUID } from 'class-validator';
import { IfPresent } from '../../http/dto-fields.js';
import { IsLogCursor } from './log-cursor.js';
import { LOGGED_ACTIONS } from './logged-actions.js';

/** The filters combine with AND. */
export class AdminLogQueryDto {
  @ApiPropertyOptional({
    enum: ADMIN_LOG_GROUPS,
    description: 'Only the events of this group. Without it all of them.',
  })
  @IfPresent()
  @IsIn(ADMIN_LOG_GROUPS)
  group?: AdminLogGroup;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Only events that this user did or that are about them. An unknown id has an empty list.',
  })
  @IfPresent()
  @IsUUID()
  userId?: string;

  @ApiPropertyOptional({
    description:
      '`nextCursor` of the page before, with the same filters. Without it the newest entries.',
  })
  @IfPresent()
  @IsLogCursor()
  cursor?: string;
}

export class AdminLogPersonDto implements AdminLogPerson {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: '`null` for an account that no longer exists.',
  })
  name!: string | null;
}

export class AdminLogModeChangeDto {
  @ApiProperty({ enum: REGISTRATION_MODES })
  from!: RegistrationMode;

  @ApiProperty({ enum: REGISTRATION_MODES })
  to!: RegistrationMode;
}

export class AdminLogSwitchChangeDto {
  @ApiProperty()
  from!: boolean;

  @ApiProperty()
  to!: boolean;
}

export class AdminLogChangesDto implements AdminLogChanges {
  @ApiPropertyOptional({ type: AdminLogModeChangeDto })
  registrationMode?: AdminLogModeChangeDto;

  @ApiPropertyOptional({ type: AdminLogSwitchChangeDto })
  householdInviteSignup?: AdminLogSwitchChangeDto;
}

/** An event of the log (S35, B37). Never the reason of a failure, a device or a household. */
export class AdminLogEntryDto implements AdminLogEntry {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'date-time' })
  occurredAt!: string;

  @ApiProperty({ enum: Object.keys(LOGGED_ACTIONS) })
  action!: AdminLogAction;

  @ApiProperty({
    type: AdminLogPersonDto,
    nullable: true,
    description:
      'The account the event is about. `null` if it is about none, for a failed sign-in without an account, and if only the actor was recorded and is deleted.',
  })
  subject!: AdminLogPersonDto | null;

  @ApiProperty({
    type: AdminLogPersonDto,
    nullable: true,
    description:
      'Who did it. `null` for the command line, for a failed attempt, and for an account that is deleted.',
  })
  actor!: AdminLogPersonDto | null;

  @ApiProperty({
    type: String,
    enum: ['cli', 'admin'],
    nullable: true,
    description: 'The command line or the administrator, if that was recorded.',
  })
  origin!: 'cli' | 'admin' | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The client address, if it was recorded.',
  })
  ip!: string | null;

  @ApiProperty({
    type: AdminLogChangesDto,
    nullable: true,
    description: 'Only for `admin.registration.updated`: the settings that changed.',
  })
  changes!: AdminLogChangesDto | null;
}

export class AdminLogPageDto implements AdminLogPage {
  @ApiProperty({ type: AdminLogEntryDto, isArray: true })
  items!: AdminLogEntryDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    description: '`cursor` of the next page; `null` at the end.',
  })
  nextCursor!: string | null;
}
