/**
 * Field error on `code` for every code that is not accepted: wrong, already used or expired. The
 * reason is never given (ADR 0024).
 */
export const MFA_CODE_INVALID = 'MFA_CODE_INVALID';

/** Body of `POST /api/auth/mfa/verify`: a code of the authenticator app or a recovery code. */
export interface MfaCodeRequest {
  /** Case, spaces and dashes do not matter. */
  code: string;
}
