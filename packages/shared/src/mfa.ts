import type { LocalMfaPolicy, SignInResponse } from './auth.js';

/**
 * Field error on `code` for every code that is not accepted: wrong, already used or expired. The
 * reason is never given (ADR 0024).
 */
export const MFA_CODE_INVALID = 'MFA_CODE_INVALID';

/** A code of the authenticator app; where the endpoint says so, a recovery code as well. */
export interface MfaCodeRequest {
  /** Case, spaces and dashes do not matter; in a recovery code O counts as 0, I and L as 1. */
  code: string;
}

/** Response of `GET /api/me/mfa`. */
export interface MfaStatusResponse {
  enabled: boolean;
  /** ISO 8601; `null` while not enabled. */
  enabledAt: string | null;
  /** Unused recovery codes, at most 10; 0 while not enabled. */
  recoveryCodesLeft: number;
  /** With `required` the second factor cannot be turned off. */
  policy: LocalMfaPolicy;
}

/** Body of `POST /api/me/mfa/enrolment`. */
export interface MfaEnrolmentRequest {
  currentPassword: string;
}

/** Body of every change of an existing second factor: the password and a code, both needed. */
export interface MfaProofRequest extends MfaEnrolmentRequest, MfaCodeRequest {}

/** A new authenticator, shown once; it counts only after its first code. */
export interface MfaEnrolmentResponse {
  /** Base32, to type in by hand. */
  secret: string;
  /** For the QR code. */
  otpauthUri: string;
}

/** New recovery codes, shown once; older ones no longer work. */
export interface MfaRecoveryCodesResponse {
  recoveryCodes: string[];
}

/** Response of `POST /api/auth/mfa/enrolment/confirm`: the sign-in is complete. */
export type MfaSignInEnrolledResponse = SignInResponse & MfaRecoveryCodesResponse;
