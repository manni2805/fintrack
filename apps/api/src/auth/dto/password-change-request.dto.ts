import type { PasswordChangeRequest } from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';

/**
 * Change password (B25). The service checks the current password (field error
 * `CURRENT_PASSWORD_INCORRECT`) and the policy for the new one (`PASSWORD_TOO_SHORT`,
 * `PASSWORD_TOO_LONG`, `PASSWORD_TOO_COMMON`); 512 UTF-16 units here only cap the request.
 */
export class PasswordChangeRequestDto implements PasswordChangeRequest {
  @ApiProperty({ format: 'password' })
  @IsString()
  @MaxLength(512)
  currentPassword!: string;

  @ApiProperty({
    format: 'password',
    description: '12 to 128 characters (Unicode code points, NFC), not a common password.',
  })
  @IsString()
  @MaxLength(512)
  newPassword!: string;
}
