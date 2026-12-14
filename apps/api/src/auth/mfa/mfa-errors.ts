import { ErrorCode, MFA_CODE_INVALID } from '@fintrack/shared';
import { ApiException } from '../../http/api-exception.js';

/** The one answer for every code that is not accepted: wrong, used or expired (ADR 0024). */
export const codeInvalid = () =>
  new ApiException(
    400,
    ErrorCode.VALIDATION_FAILED,
    {},
    { code: { code: MFA_CODE_INVALID, params: {} } },
  );

/** The request has no pending sign-in (any more): the user signs in again with the password. */
export const signInExpired = () => new ApiException(401, ErrorCode.MFA_SIGN_IN_EXPIRED);
