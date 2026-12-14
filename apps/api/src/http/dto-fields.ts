import { ValidateBy, ValidateIf } from 'class-validator';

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

/** For `@Transform()`: trims a string; anything else is left for the validators to reject. */
export const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
