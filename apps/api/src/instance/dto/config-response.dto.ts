import { type ConfigResponse, REGISTRATION_MODES, type RegistrationMode } from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';

export class ConfigResponseDto implements ConfigResponse {
  @ApiProperty({ description: 'True while no user exists: the app shows the instance setup.' })
  setupRequired!: boolean;

  @ApiProperty({ enum: REGISTRATION_MODES })
  registrationMode!: RegistrationMode;

  @ApiProperty({ description: 'True when SMTP is configured.' })
  mailEnabled!: boolean;
}
