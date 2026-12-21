import { MAX_CALENDAR_DATE, MIN_CALENDAR_DATE, isCalendarDate } from '@fintrack/shared';
import { applyDecorators } from '@nestjs/common';
import { IsString, Matches, MaxLength, ValidateBy, ValidateIf, isEmail } from 'class-validator';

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

/** White space, control characters and characters without a visible shape. */
const BLANK_OR_INVISIBLE = /[\s\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/u;

/**
 * An e-mail address that FinTrack stores or sends mail to, at most 254 characters, without white
 * space, control characters and invisible characters. `isEmail()` accepts them in places, but
 * nodemailer then sends the mail to another address than the stored one: `vic<U+2003>tim@…` goes to
 * `tim@…`, and a zero width space disappears from a domain. A normal space in a quoted local part
 * (`"a b"@example.org`) would arrive, but is refused as well: one simple rule, and hardly anyone has
 * such an address. The field error is `IS_EMAIL` for all of them. Not for the sign-in, where a
 * malformed address is an unknown one.
 */
export const NewEmail = () =>
  applyDecorators(
    IsString(),
    ValidateBy({
      name: 'isEmail',
      validator: {
        validate: (value: unknown) => isEmail(value) && !BLANK_OR_INVISIBLE.test(value as string),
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

/**
 * The last page a list can be asked for. With it the offset of every list, at most 100 records a
 * page, fits `bigint` of PostgreSQL and is an exact number in JavaScript.
 */
export const MAX_PAGE = 1_000_000;

/** For `@Transform()`: trims a string; anything else is left for the validators to reject. */
export const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
