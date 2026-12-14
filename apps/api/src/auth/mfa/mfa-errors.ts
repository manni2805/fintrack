import { CURRENT_PASSWORD_INCORRECT, ErrorCode, MFA_CODE_INVALID } from '@fintrack/shared';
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

/** There is a confirmed second factor already. */
export const alreadyEnabled = () => new ApiException(409, ErrorCode.MFA_ALREADY_ENABLED);

/** No new authenticator waits for its first code (any more). */
export const enrolmentExpired = () => new ApiException(409, ErrorCode.MFA_ENROLMENT_EXPIRED);

/** There is no second factor to change. */
export const notEnabled = () => new ApiException(409, ErrorCode.MFA_NOT_ENABLED);

/** The current password was wrong, the same field error as in the password change. */
export const passwordIncorrect = () =>
  new ApiException(
    400,
    ErrorCode.VALIDATION_FAILED,
    {},
    { currentPassword: { code: CURRENT_PASSWORD_INCORRECT, params: {} } },
  );
