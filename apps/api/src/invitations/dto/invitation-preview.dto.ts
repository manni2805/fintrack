import type {
  InvitationAcceptRequest,
  InvitationHouseholdPreview,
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

export class InvitationAcceptRequestDto implements InvitationAcceptRequest {
  @ApiProperty({
    pattern: TOKEN_PATTERN.source,
    description: 'The token from the fragment of the household invitation link.',
  })
  @IsString()
  @Matches(TOKEN_PATTERN)
  token!: string;
}

export class InvitationHouseholdPreviewDto implements InvitationHouseholdPreview {
  @ApiProperty()
  name!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Display name of the inviting admin; `null` after their account was deleted.',
  })
  inviterName!: string | null;

  @ApiProperty({ description: 'The permission the invitee gets.' })
  canEdit!: boolean;
}

export class InvitationPreviewResponseDto implements InvitationPreviewResponse {
  @ApiProperty({
    enum: ['app', 'household'],
    description:
      '`app`: an invitation to create an account. `household`: an invitation into a shared household.',
  })
  kind!: InvitationKind;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;

  @ApiProperty({
    description: 'True if only the invited e-mail address can use it; the address is not returned.',
  })
  boundToEmail!: boolean;

  @ApiProperty({
    description:
      'True if a signed-out visitor may create an account with it. Household invitations: in `open` mode, or in `invite` and `closed` mode when `household_invite_signup` is on.',
  })
  signupAllowed!: boolean;

  @ApiProperty({
    type: InvitationHouseholdPreviewDto,
    nullable: true,
    description: 'The household of a household invitation; `null` for an app invitation.',
  })
  household!: InvitationHouseholdPreviewDto | null;
}
