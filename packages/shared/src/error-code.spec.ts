import { describe, expect, it } from 'vitest';
import { ErrorCode, isErrorCode } from './index.js';

describe('ErrorCode', () => {
  it('contains the first error codes of the API', () => {
    expect(Object.keys(ErrorCode)).toEqual([
      'VALIDATION_FAILED',
      'NOT_FOUND',
      'UNAUTHENTICATED',
      'CSRF_INVALID',
      'RATE_LIMITED',
      'FORBIDDEN',
      'BAD_REQUEST',
      'INTERNAL_ERROR',
      'INVALID_CREDENTIALS',
      'ACCOUNT_DEACTIVATED',
      'SETUP_ALREADY_COMPLETED',
      'REGISTRATION_CLOSED',
      'INVITATION_INVALID',
      'INVITATION_EMAIL_MISMATCH',
      'EMAIL_TAKEN',
      'RESET_TOKEN_INVALID',
      'LAST_ADMIN',
      'LAST_INSTANCE_ADMIN',
      'ALREADY_MEMBER',
      'MAIL_DELIVERY_FAILED',
      'MAIL_DISABLED',
      'MFA_SIGN_IN_EXPIRED',
      'MFA_ALREADY_ENABLED',
      'MFA_NOT_ENABLED',
      'USER_DEACTIVATED',
      'USER_HAS_NO_PASSWORD',
      'TRANSFER_TARGET_INVALID',
      'MFA_ENROLMENT_EXPIRED',
      'ID_CONFLICT',
      'ACCOUNT_LIMIT_REACHED',
      'ACCOUNT_HAS_GOALS',
      'GOAL_LIMIT_REACHED',
      'CYCLE_COMPLETED',
      'DEPOSIT_ALREADY_WITHDRAWN',
      'SAVED_TOO_HIGH',
      'RESTORE_NOT_POSSIBLE',
      'RESTORE_WINDOW_ENDED',
      'RATE_LIMIT_REACHED',
      'RATE_ENDED',
      'EXPORT_TOO_LARGE',
      'EXPORT_BUSY',
      'PERSONS_LIMIT_REACHED',
      'PERSON_IS_ACCOUNT_OWNER',
      'PERSON_HAS_HOLDERS',
      'EXEMPTION_TAX_YEAR_OUT_OF_RANGE',
      'EXEMPTION_YEAR_EXISTS',
      'EXEMPTION_PARTNER_HAS_YEAR',
      'EXEMPTION_ALLOWANCE_EXCEEDED',
      'EXEMPTION_YEAR_HAS_ORDERS',
      'EXEMPTION_BANK_TAKEN',
      'EXEMPTION_ORDER_EXCEEDED',
      'EXEMPTION_ORDER_BELOW_USAGE',
      'EXEMPTION_ORDER_HAS_USAGES',
      'IMAGE_TOO_LARGE',
      'IMAGE_TYPE_UNSUPPORTED',
      'IMAGE_DIMENSIONS_TOO_LARGE',
      'IMAGE_UNREADABLE',
      'IMAGE_BUSY',
      'PUSH_DISABLED',
    ]);
  });

  it('uses the name of each code as its value on the wire', () => {
    for (const [name, value] of Object.entries(ErrorCode)) {
      expect(value).toBe(name);
    }
  });

  it('cannot be changed at runtime', () => {
    expect(Object.isFrozen(ErrorCode)).toBe(true);
  });
});

describe('isErrorCode', () => {
  it.each(Object.values(ErrorCode))('accepts %s', (code) => {
    expect(isErrorCode(code)).toBe(true);
  });

  it.each(['', 'not_found', 'UNKNOWN', 'toString', 'constructor', 42, null, undefined, {}])(
    'rejects %s',
    (value) => {
      expect(isErrorCode(value)).toBe(false);
    },
  );
});
