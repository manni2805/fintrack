import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { MfaPolicyService } from '../auth/mfa/mfa-policy.service.js';
import { Public } from '../auth/session/public.decorator.js';
import { APP_CONFIG, type AppConfig } from '../config/app-config.js';
import { ConfigResponseDto } from './dto/config-response.dto.js';
import { InstanceSettingsService } from './instance-settings.service.js';

@ApiTags('config')
@Controller('config')
export class ConfigController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly settings: InstanceSettingsService,
    private readonly mfaPolicy: MfaPolicyService,
  ) {}

  /**
   * What the app needs before anyone signs in (ADR 0010): whether the instance still needs its
   * admin, the registration mode, whether mail is configured, whether a second factor is
   * required, and the public key for Web Push. No versions, no secrets.
   */
  @Public()
  @Get()
  @ApiOperation({
    summary: 'Instance configuration for the app start',
    description: 'Public. No versions or secrets.',
  })
  @ApiOkResponse({ type: ConfigResponseDto })
  async getConfig(): Promise<ConfigResponseDto> {
    const [setupRequired, settings] = await Promise.all([
      this.settings.setupRequired(),
      this.settings.get(),
    ]);
    return {
      setupRequired,
      registrationMode: settings.registrationMode,
      mailEnabled: this.config.smtp !== null,
      localMfa: this.mfaPolicy.local,
      pushEnabled: this.config.webPush !== null,
      vapidPublicKey: this.config.webPush?.publicKey ?? null,
    };
  }
}
