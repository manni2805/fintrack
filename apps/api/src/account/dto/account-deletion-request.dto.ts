import type { AccountDeletionRequest } from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';
import { IfPresent } from '../../http/dto-fields.js';

/** Delete the own account (B26). The service checks password and code, like `turn-off`. */
export class AccountDeletionRequestDto implements AccountDeletionRequest {
  @ApiProperty({ format: 'password' })
  @IsString()
  @MaxLength(512)
  currentPassword!: string;

  @ApiPropertyOptional({
    maxLength: 64,
    description:
      'Needed with a second factor (field error `IS_STRING` if it is missing), ignored without: six digits of the authenticator app or a recovery code.',
  })
  @IfPresent()
  @IsString()
  @MaxLength(64)
  code?: string;
}
