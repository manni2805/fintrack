import {
  ErrorCode,
  HOUSEHOLD_NAME_TAKEN,
  MAIL_DISABLED,
  MFA_CODE_INVALID,
  isErrorCode,
} from '@fintrack/shared';
import { ApiError } from './api-error';

/** A translation key with its parameters: `t(message.key, message.params)`. */
export interface Message {
  key: string;
  params: Record<string, unknown>;
}

/** Field error codes the app translates (`errors.field.<CODE>`); others read "check this entry". */
const FIELD_CODES = new Set([
  'IS_NOT_EMPTY',
  'IS_EMAIL',
  'MAX_LENGTH',
  'PASSWORD_TOO_SHORT',
  'PASSWORD_TOO_LONG',
  'PASSWORD_TOO_COMMON',
  'CURRENT_PASSWORD_INCORRECT',
  'PASSWORD_MISMATCH',
  HOUSEHOLD_NAME_TAKEN,
  MAIL_DISABLED,
  MFA_CODE_INVALID,
]);

/**
 * The text for a failed request as a whole (a banner or the error of a form, ADR 0017):
 * `errors.code.<CODE>` with the problem's parameters; `429` with its waiting time in seconds or
 * whole minutes; no connection; anything else the generic text.
 */
export function errorMessage(error: unknown): Message {
  if (!(error instanceof ApiError)) return { key: 'errors.code.INTERNAL_ERROR', params: {} };
  if (error.status === 0) return { key: 'errors.network', params: {} };
  if (error.code === ErrorCode.RATE_LIMITED) {
    const seconds = error.retryAfterSeconds;
    if (seconds === null) return { key: 'errors.rateLimitedLater', params: {} };
    return seconds < 60
      ? { key: 'errors.code.RATE_LIMITED', params: { unit: 'seconds', n: Math.max(1, seconds) } }
      : {
          key: 'errors.code.RATE_LIMITED',
          params: { unit: 'minutes', n: Math.ceil(seconds / 60) },
        };
  }
  if (error.code !== null && isErrorCode(error.code)) {
    return { key: `errors.code.${error.code}`, params: error.params };
  }
  return { key: 'errors.code.INTERNAL_ERROR', params: {} };
}

/** The field errors of a `VALIDATION_FAILED`, keyed by property, as texts. */
export function fieldMessages(error: unknown): Record<string, Message> {
  if (!(error instanceof ApiError)) return {};
  return Object.fromEntries(
    Object.entries(error.fieldErrors).map(([path, { code, params }]) => [
      path,
      FIELD_CODES.has(code)
        ? { key: `errors.field.${code}`, params }
        : { key: 'errors.field.INVALID', params: {} },
    ]),
  );
}

/** A field error the page decides itself, e.g. `PASSWORD_MISMATCH`. */
export const fieldMessage = (code: string, params: Record<string, unknown> = {}): Message => ({
  key: `errors.field.${code}`,
  params,
});
