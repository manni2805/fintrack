import {
  LOCAL_MFA_POLICIES,
  type LocalMfaPolicy,
  type MfaCodeRequest,
  type MfaEnrolmentRequest,
  type MfaEnrolmentResponse,
  type MfaProofRequest,
  type MfaRecoveryCodesResponse,
  type MfaSignInEnrolledResponse,
  type MfaStatusResponse,
} from '@fintrack/shared';
import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';
import { SignInResponseDto } from '../../dto/sign-in-response.dto.js';

/** The service checks the code itself (`MFA_CODE_INVALID`); 64 characters only cap the request. */
export class MfaCodeRequestDto implements MfaCodeRequest {
  @ApiProperty({
    maxLength: 64,
    description:
      'Six digits of the authenticator app or, except when confirming a new authenticator, a recovery code; case, spaces and dashes do not matter, and in a recovery code O counts as 0, I and L as 1.',
  })
  @IsString()
  @MaxLength(64)
  code!: string;
}

export class MfaStatusResponseDto implements MfaStatusResponse {
  @ApiProperty()
  enabled!: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  enabledAt!: string | null;

  @ApiProperty({ type: 'integer', minimum: 0, maximum: 10 })
  recoveryCodesLeft!: number;

  @ApiProperty({
    enum: LOCAL_MFA_POLICIES,
    description: 'With `required` the second factor cannot be turned off.',
  })
  policy!: LocalMfaPolicy;
}

export class MfaEnrolmentRequestDto implements MfaEnrolmentRequest {
  @ApiProperty({ format: 'password' })
  @IsString()
  @MaxLength(512)
  currentPassword!: string;
}

export class MfaProofRequestDto extends MfaCodeRequestDto implements MfaProofRequest {
  @ApiProperty({ format: 'password' })
  @IsString()
  @MaxLength(512)
  currentPassword!: string;
}

export class MfaEnrolmentResponseDto implements MfaEnrolmentResponse {
  @ApiProperty({ description: 'Base32, to type in by hand.' })
  secret!: string;

  @ApiProperty({ description: 'For the QR code (Key URI format).' })
  otpauthUri!: string;
}

export class MfaRecoveryCodesResponseDto implements MfaRecoveryCodesResponse {
  @ApiProperty({ type: [String], description: 'Ten single-use codes; shown only here.' })
  recoveryCodes!: string[];
}

export class MfaSignInEnrolledResponseDto
  extends SignInResponseDto
  implements MfaSignInEnrolledResponse
{
  @ApiProperty({ type: [String], description: 'Ten single-use codes; shown only here.' })
  recoveryCodes!: string[];
}
