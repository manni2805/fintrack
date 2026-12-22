import type { AdminPasswordLink, AdminUserInfo, AdminUserSummary } from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';

/** A one-time link to set a new password (B34). */
export class AdminPasswordLinkDto implements AdminPasswordLink {
  @ApiProperty({
    description: '`APP_URL/reset-password#token=…`; works once and is only in this answer.',
  })
  link!: string;

  @ApiProperty({ format: 'date-time', description: '24 hours from now.' })
  expiresAt!: string;
}

/** Exactly what ADR 0030 lets the administrator see of a person; `admin-privacy.spec.ts` guards it. */
export class AdminUserSummaryDto implements AdminUserSummary {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ description: 'Display name.' })
  name!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description:
      'The last completed sign-in, after the second factor. `null` if there was none, or none in the audit log when this column was added.',
  })
  lastSignInAt!: string | null;

  @ApiProperty({ description: 'Whether the account has a confirmed second factor.' })
  mfaEnabled!: boolean;

  @ApiProperty({ description: 'The one administrator of this instance.' })
  isInstanceAdmin!: boolean;

  @ApiProperty({ description: 'The administrator keeps the account from being used.' })
  deactivated!: boolean;
}

export class AdminUserDto extends AdminUserSummaryDto implements AdminUserInfo {
  @ApiProperty({
    type: String,
    enum: ['password'],
    nullable: true,
    description: '`null` for an account without a password.',
  })
  signInMethod!: 'password' | null;

  @ApiProperty({ type: 'integer', description: 'Signed-in sessions that have not expired.' })
  sessionCount!: number;

  @ApiProperty({ type: 'integer', description: 'With the private household; never which ones.' })
  householdCount!: number;
}
