import { ValidateIf } from 'class-validator';

/** Validate only when the field is present; unlike `@IsOptional()` a `null` is still rejected. */
export const IfPresent = () => ValidateIf((_object: object, value: unknown) => value !== undefined);

/** For `@Transform()`: trims a string; anything else is left for the validators to reject. */
export const trimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
