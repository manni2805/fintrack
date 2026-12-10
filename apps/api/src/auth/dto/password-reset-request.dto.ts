import type { PasswordResetRequest } from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, MaxLength } from 'class-validator';
import { TOKEN_PATTERN } from '../session/tokens.js';

/**
 * Reset with a link (A04). The new password's length and the common-password check are applied by
 * the service (field errors on `password`); 512 UTF-16 units here only cap the request.
 */
export class PasswordResetRequestDto implements PasswordResetRequest {
  @ApiProperty({
    pattern: TOKEN_PATTERN.source,
    description: 'The token from the fragment of the reset link (`/reset-password#token=…`).',
  })
  @IsString()
  @Matches(TOKEN_PATTERN)
  token!: string;

  @ApiProperty({
    format: 'password',
    description: '12 to 128 characters (Unicode code points, NFC), not a common password.',
  })
  @IsString()
  @MaxLength(512)
  password!: string;
}
