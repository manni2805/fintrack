import type { RegisterRequest } from '@fintrack/shared';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches } from 'class-validator';
import { TOKEN_PATTERN } from '../../auth/session/tokens.js';
import { SetupRequestDto } from '../../instance/dto/setup-request.dto.js';

/**
 * Sign-up (A02, A05): the fields and rules of the instance setup, plus the token of an invitation
 * link. Password length and the common-password check are applied by the service.
 */
export class RegisterRequestDto extends SetupRequestDto implements RegisterRequest {
  @ApiPropertyOptional({
    pattern: TOKEN_PATTERN.source,
    description:
      'Token from the fragment of an invitation link (`/invitation#token=…`). Required in registration mode `invite`.',
  })
  @IsOptional()
  @IsString()
  @Matches(TOKEN_PATTERN)
  invitationToken?: string;
}
