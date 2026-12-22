import {
  ACCOUNT_NAME_TAKEN,
  ACCOUNT_UNKNOWN,
  BANK_KEY_AND_NAME,
  CLIENT_ID_OUT_OF_WINDOW,
  COUNT_BELOW_EXECUTED,
  CYCLE_NEEDS_GOAL,
  DATE_IN_FUTURE,
  DATE_IN_PAST,
  END_BEFORE_START,
  ErrorCode,
  GOAL_NAME_TAKEN,
  GOAL_UNKNOWN,
  HOUSEHOLD_NAME_TAKEN,
  TIME_ZONE_UNKNOWN,
  MAIL_DISABLED,
  PERSON_UNKNOWN,
  RATE_DATE_TAKEN,
  MFA_CODE_INVALID,
  USAGE_DATE_OUTSIDE_TAX_YEAR,
  WITHDRAWAL_EXCEEDS_SAVED,
  isErrorCode,
} from '@fintrack/shared';
import { ApiError, isUnanswered } from './api-error';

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
  TIME_ZONE_UNKNOWN,
  MAIL_DISABLED,
  MFA_CODE_INVALID,
  CLIENT_ID_OUT_OF_WINDOW,
  ACCOUNT_NAME_TAKEN,
  BANK_KEY_AND_NAME,
  ACCOUNT_UNKNOWN,
  GOAL_NAME_TAKEN,
  GOAL_UNKNOWN,
  WITHDRAWAL_EXCEEDS_SAVED,
  ErrorCode.DEPOSIT_ALREADY_WITHDRAWN,
  ErrorCode.SAVED_TOO_HIGH,
  DATE_IN_FUTURE,
  CYCLE_NEEDS_GOAL,
  DATE_IN_PAST,
  END_BEFORE_START,
  COUNT_BELOW_EXECUTED,
  RATE_DATE_TAKEN,
  PERSON_UNKNOWN,
  USAGE_DATE_OUTSIDE_TAX_YEAR,
]);

/** Above this many minutes the waiting time is given in hours (a daily limit of codes, ADR 0024). */
const MAX_MINUTES = 90;

/** Rounded up, so nobody is told to try again too early. */
function waitingTime(seconds: number): { unit: 'seconds' | 'minutes' | 'hours'; n: number } {
  if (seconds < 60) return { unit: 'seconds', n: Math.max(1, seconds) };
  const minutes = Math.ceil(seconds / 60);
  if (minutes <= MAX_MINUTES) return { unit: 'minutes', n: minutes };
  return { unit: 'hours', n: Math.ceil(seconds / 3600) };
}

/**
 * The text for a failed request as a whole (a banner or the error of a form, ADR 0017):
 * `errors.code.<CODE>` with the problem's parameters; `429` with its waiting time in seconds,
 * minutes or hours; no connection; anything else the generic text.
 */
export function errorMessage(error: unknown): Message {
  if (!(error instanceof ApiError)) return { key: 'errors.code.INTERNAL_ERROR', params: {} };
  if (isUnanswered(error)) return { key: 'errors.network', params: {} };
  if (error.code === ErrorCode.RATE_LIMITED) {
    const seconds = error.retryAfterSeconds;
    if (seconds === null) return { key: 'errors.rateLimitedLater', params: {} };
    return { key: 'errors.code.RATE_LIMITED', params: waitingTime(seconds) };
  }
  if (error.code !== null && isErrorCode(error.code)) {
    return { key: `errors.code.${error.code}`, params: error.params };
  }
  return { key: 'errors.code.INTERNAL_ERROR', params: {} };
}

/** The waiting time of a `429` alone, for a banner whose title says that there were too many attempts. */
export function limitMessage({ retryAfterSeconds: seconds }: ApiError): Message {
  if (seconds === null) return { key: 'mfa.limited.later', params: {} };
  return { key: 'mfa.limited.text', params: waitingTime(seconds) };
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

/** Checks a name as the API does: not empty, at most `max` characters after trimming. */
export function nameError(name: string, max: number): Message | null {
  if (name === '') return fieldMessage('IS_NOT_EMPTY');
  return [...name].length > max ? fieldMessage('MAX_LENGTH') : null;
}
