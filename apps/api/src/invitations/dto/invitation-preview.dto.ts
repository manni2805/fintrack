import type {
  InvitationKind,
  InvitationPreviewRequest,
  InvitationPreviewResponse,
} from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';
import { TOKEN_PATTERN } from '../../auth/session/tokens.js';

export class InvitationPreviewRequestDto implements InvitationPreviewRequest {
  @ApiProperty({
    pattern: TOKEN_PATTERN.source,
    description: 'The token from the fragment of the invitation link (`/invitation#token=…`).',
  })
  @IsString()
  @Matches(TOKEN_PATTERN)
  token!: string;
}

export class InvitationPreviewResponseDto implements InvitationPreviewResponse {
  @ApiProperty({
    enum: ['app', 'household'],
    description: '`app`: an invitation to create an account. `household` follows with households.',
  })
  kind!: InvitationKind;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;

  @ApiProperty({
    description: 'True if only the invited e-mail address can use it; the address is not returned.',
  })
  boundToEmail!: boolean;

  @ApiProperty({ description: 'True if a signed-out visitor may create an account with it.' })
  signupAllowed!: boolean;
}
