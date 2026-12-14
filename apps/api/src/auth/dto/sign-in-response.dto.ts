import { SIGN_IN_STATUSES, type SignInResponse, type SignInStatus } from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';

export class SignInResponseDto implements SignInResponse {
  @ApiProperty({
    enum: SIGN_IN_STATUSES,
    description:
      '`signedIn`: the cookie holds a signed-in session. `mfaRequired` and `mfaEnrolmentRequired`: nobody is signed in yet; the cookie holds a pending sign-in for the MFA endpoints (10 minutes). Fetch the new CSRF token in every case.',
  })
  status!: SignInStatus;
}
