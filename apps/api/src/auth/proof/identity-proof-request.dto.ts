import type { IdentityProofRequest } from '@fintrack/shared';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';
import { IfPresent } from '../../http/dto-fields.js';

/** What a sensitive action asks for again; `IdentityProof` checks it. */
export class IdentityProofRequestDto implements IdentityProofRequest {
  @ApiProperty({ format: 'password', description: 'The password of the signed-in user.' })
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
