import {
  type ConfigResponse,
  LOCAL_MFA_POLICIES,
  type LocalMfaPolicy,
  REGISTRATION_MODES,
  type RegistrationMode,
} from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';

export class ConfigResponseDto implements ConfigResponse {
  @ApiProperty({ description: 'True while no user exists: the app shows the instance setup.' })
  setupRequired!: boolean;

  @ApiProperty({ enum: REGISTRATION_MODES })
  registrationMode!: RegistrationMode;

  @ApiProperty({ description: 'True when SMTP is configured.' })
  mailEnabled!: boolean;

  @ApiProperty({
    enum: LOCAL_MFA_POLICIES,
    description: 'Whether accounts that sign in with a password need a second factor.',
  })
  localMfa!: LocalMfaPolicy;

  @ApiProperty({ description: 'True when the keys for Web Push are configured.' })
  pushEnabled!: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'The public VAPID key, base64url: the `applicationServerKey` of `PushManager.subscribe()`. `null` without Web Push.',
  })
  vapidPublicKey!: string | null;
}
