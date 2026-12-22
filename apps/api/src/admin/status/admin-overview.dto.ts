import {
  type AdminOverview,
  type AdminOverviewNotes,
  type AdminUserCounts,
  REGISTRATION_MODES,
  type RegistrationMode,
} from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';

export class AdminUserCountsDto implements AdminUserCounts {
  @ApiProperty({ type: 'integer', description: 'Every account, the deactivated ones too.' })
  total!: number;

  @ApiProperty({ type: 'integer' })
  deactivated!: number;
}

export class AdminOverviewNotesDto implements AdminOverviewNotes {
  @ApiProperty({ description: '`clientAddressIsGateway` of `GET /api/admin/status`.' })
  clientAddress!: boolean;

  @ApiProperty({ description: 'No mail server is set.' })
  mailDisabled!: boolean;
}

/** The numbers of the start page of the administration (S30). */
export class AdminOverviewDto implements AdminOverview {
  @ApiProperty({ type: AdminUserCountsDto })
  users!: AdminUserCountsDto;

  @ApiProperty({ enum: REGISTRATION_MODES })
  registrationMode!: RegistrationMode;

  @ApiProperty({
    type: 'integer',
    description: 'Not used, withdrawn or expired; in every registration mode.',
  })
  openInvitations!: number;

  @ApiProperty({ type: AdminOverviewNotesDto, description: 'What the status has a note about.' })
  notes!: AdminOverviewNotesDto;
}
