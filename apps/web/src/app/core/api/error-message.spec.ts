import { TestBed } from '@angular/core/testing';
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
  RATE_DATE_TAKEN,
  USAGE_DATE_OUTSIDE_TAX_YEAR,
  WITHDRAWAL_EXCEEDS_SAVED,
} from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { provideTestApp } from '../../../testing/test-app';
import { ApiError } from './api-error';
import { type Message, errorMessage, fieldMessage, fieldMessages } from './error-message';

describe('error messages (ADR 0017)', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));

  const text = (message: Message, lang: 'de' | 'en' = 'en') =>
    TestBed.inject(TranslocoService).translate(message.key, message.params, lang);

  it.each(Object.values(ErrorCode))('has a German and an English text for %s', (code) => {
    const message = errorMessage(new ApiError(400, code));
    expect(message.key).toBe(
      code === ErrorCode.RATE_LIMITED ? 'errors.rateLimitedLater' : `errors.code.${code}`,
    );
    for (const lang of ['de', 'en'] as const) expect(text(message, lang)).not.toBe(message.key);
  });

  it.each([
    [1, 'Too many attempts. Try again in 1 second.'],
    [45, 'Too many attempts. Try again in 45 seconds.'],
    [60, 'Too many attempts. Try again in 1 minute.'],
    [61, 'Too many attempts. Try again in 2 minutes.'],
    [900, 'Too many attempts. Try again in 15 minutes.'],
    [5400, 'Too many attempts. Try again in 90 minutes.'],
    [5401, 'Too many attempts. Try again in about 2 hours.'],
    [17_940, 'Too many attempts. Try again in about 5 hours.'],
    [86_400, 'Too many attempts. Try again in about 24 hours.'],
  ])('shows a Retry-After of %s s as "%s"', (seconds, expected) => {
    const error = new ApiError(429, ErrorCode.RATE_LIMITED, {}, {}, seconds);
    expect(text(errorMessage(error))).toBe(expected);
  });

  it('says hours in German too, until the limit of a day ends', () => {
    const error = new ApiError(429, ErrorCode.RATE_LIMITED, {}, {}, 5 * 3600);
    expect(text(errorMessage(error), 'de')).toBe(
      'Zu viele Versuche. Versuche es in etwa 5 Stunden erneut.',
    );
  });

  it('says "later" when a 429 has no Retry-After', () => {
    expect(errorMessage(new ApiError(429, ErrorCode.RATE_LIMITED)).key).toBe(
      'errors.rateLimitedLater',
    );
  });

  it('tells a request that never reached the server from a server error', () => {
    expect(errorMessage(new ApiError(0, null)).key).toBe('errors.network');
    // A proxy in front of a FinTrack that is not running; with a code it is an answer of the API.
    expect(errorMessage(new ApiError(502, null)).key).toBe('errors.network');
    expect(errorMessage(new ApiError(500, null)).key).toBe('errors.code.INTERNAL_ERROR');
    expect(errorMessage(new Error('anything')).key).toBe('errors.code.INTERNAL_ERROR');
  });

  it('shows field errors with their parameters and unknown codes as "check this entry"', () => {
    const error = new ApiError(
      400,
      ErrorCode.VALIDATION_FAILED,
      {},
      {
        password: { code: 'PASSWORD_TOO_SHORT', params: { min: 12 } },
        name: { code: 'SOMETHING_NEW', params: {} },
      },
    );
    const messages = fieldMessages(error);
    expect(text(messages['password']!)).toBe('Use at least 12 characters.');
    expect(text(messages['name']!, 'de')).toBe(text(fieldMessage('INVALID'), 'de'));
    expect(fieldMessages(new Error('x'))).toEqual({});
  });

  it.each([
    HOUSEHOLD_NAME_TAKEN,
    TIME_ZONE_UNKNOWN,
    MAIL_DISABLED,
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
    USAGE_DATE_OUTSIDE_TAX_YEAR,
  ])('translates the field error %s in both languages', (code) => {
    const error = new ApiError(
      400,
      ErrorCode.VALIDATION_FAILED,
      {},
      { name: { code, params: { minCents: 1, maxCents: 1, executedCount: 1, taxYear: 2026 } } },
    );
    const message = fieldMessages(error)['name']!;
    expect(message.key).toBe(`errors.field.${code}`);
    for (const lang of ['de', 'en'] as const) expect(text(message, lang)).not.toBe(message.key);
  });
});
