import { Matches, ValidateBy, ValidateIf } from 'class-validator';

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
 * The last page a list can be asked for. With it the offset of every list, at most 100 records a
 * page, fits `bigint` of PostgreSQL and is an exact number in JavaScript.
 */
export const MAX_PAGE = 1_000_000;

/** For `@Transform()`: trims a string; anything else is left for the validators to reject. */
export const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
