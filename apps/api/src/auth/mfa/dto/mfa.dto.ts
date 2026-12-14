import type { MfaCodeRequest } from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';

/** The service checks the code itself (`MFA_CODE_INVALID`); 64 characters only cap the request. */
export class MfaCodeRequestDto implements MfaCodeRequest {
  @ApiProperty({
    maxLength: 64,
    description:
      'Six digits of the authenticator app, or a recovery code; case, spaces and dashes do not matter.',
  })
  @IsString()
  @MaxLength(64)
  code!: string;
}
