import {
  type AdminMailServer,
  type AdminStatus,
  LOCAL_MFA_POLICIES,
  type LocalMfaPolicy,
} from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';

export class AdminMailServerDto implements AdminMailServer {
  @ApiProperty({ example: 'smtp.example.org:587', description: '`SMTP_HOST` and `SMTP_PORT`.' })
  server!: string;

  @ApiProperty({
    example: 'fintrack@example.org',
    description: 'The address of `SMTP_FROM`, without a name.',
  })
  sender!: string;
}

/** What S34 shows. Never `SMTP_USER`, a secret, or whether one is set. */
export class AdminStatusDto implements AdminStatus {
  @ApiProperty({
    enum: LOCAL_MFA_POLICIES,
    description: '`AUTH_LOCAL_MFA`: whether every account with a password needs a second factor.',
  })
  localMfa!: LocalMfaPolicy;

  @ApiProperty({
    type: AdminMailServerDto,
    nullable: true,
    description: '`null` without `SMTP_HOST`: FinTrack sends no mail.',
  })
  mail!: AdminMailServerDto | null;

  @ApiProperty({ example: 'https://fintrack.example.org', description: 'The origin of `APP_URL`.' })
  appUrl!: string;

  @ApiProperty({ description: 'The client address of this request, as FinTrack sees it.' })
  clientAddress!: string;

  @ApiProperty({
    description:
      'Whether that is the gateway of the container: then the reverse proxy on the same host is missing in `TRUSTED_PROXIES`. `false` also if the gateway is unknown.',
  })
  clientAddressIsGateway!: boolean;

  @ApiProperty({ type: 'integer', format: 'int64' })
  databaseSizeBytes!: number;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description:
      'The end of the last run of the savings rates in which none failed; `null` before the first.',
  })
  lastRatesRunAt!: string | null;
}
