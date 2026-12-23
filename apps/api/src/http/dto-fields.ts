import { MAX_CALENDAR_DATE, MIN_CALENDAR_DATE, isCalendarDate, isTimeZone } from '@fintrack/shared';
import { applyDecorators } from '@nestjs/common';
import { IsString, Matches, MaxLength, ValidateBy, ValidateIf, isUUID } from 'class-validator';
import { isNewEmail } from '../identity/email.js';

/** Validate only when the field is present; unlike `@IsOptional()` a `null` is still rejected. */
export const IfPresent = () => ValidateIf((_object: object, value: unknown) => value !== undefined);

/**
 * At most `max` characters, counted in code points like `char_length` of PostgreSQL, so a text that
 * passes also fits the check constraint. `@MaxLength()` does not count the variation selectors of
 * emojis. The field error is the same, `MAX_LENGTH`.
 */
export const MaxCodePoints = (max: number) =>
  ValidateBy({
    name: 'maxLength',
    constraints: [max],
    validator: {
      validate: (value: unknown) => typeof value === 'string' && [...value].length <= max,
      defaultMessage: () => `$property must have at most ${max} characters`,
    },
  });

/**
 * A text of one line without control characters, for names. PostgreSQL refuses NUL in a text, so it
 * must not get past the DTO. The field error is `MATCHES`.
 */
export const OneLine = () => Matches(/^\P{Cc}*$/u);

/**
 * An e-mail address that FinTrack stores or sends mail to (`isNewEmail()`), at most 254 characters.
 * The field error is `IS_EMAIL`. Not for the sign-in, where a malformed address is an unknown one.
 */
export const NewEmail = () =>
  applyDecorators(
    IsString(),
    ValidateBy({
      name: 'isEmail',
      validator: {
        validate: isNewEmail,
        defaultMessage: () =>
          '$property must be an e-mail address without spaces, control or invisible characters',
      },
    }),
    MaxLength(254),
  );

/**
 * A day of the calendar, `YYYY-MM-DD`, within the limits of `isCalendarDate()`. It stays a string on
 * its way to the database and back. The field error is `IS_DATE_STRING`.
 */
export const CalendarDate = () =>
  ValidateBy({
    name: 'isDateString',
    validator: {
      validate: isCalendarDate,
      defaultMessage: () =>
        `$property must be a date from ${MIN_CALENDAR_DATE} to ${MAX_CALENDAR_DATE}`,
    },
  });

/** The name of a time zone that this server knows. The field error is `TIME_ZONE_UNKNOWN`. */
export const KnownTimeZone = () =>
  ValidateBy({
    name: 'timeZoneUnknown',
    validator: {
      validate: isTimeZone,
      defaultMessage: () => '$property must be the name of a time zone',
    },
  });

/** Every key of the `Map` is a UUID. The field error is `IS_UUID`, at the field itself. */
export const UuidKeys = () =>
  ValidateBy({
    name: 'isUuid',
    validator: {
      validate: (value: unknown) =>
        value instanceof Map && [...value.keys()].every((key) => isUUID(key)),
      defaultMessage: () => '$property must have UUIDs as keys',
    },
  });

/**
 * The last page a list can be asked for. With it the offset of every list, at most 100 records a
 * page, fits `bigint` of PostgreSQL and is an exact number in JavaScript.
 */
export const MAX_PAGE = 1_000_000;

/** For `@Transform()`: trims a string; anything else is left for the validators to reject. */
export const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
