import { ErrorCode, type FieldError } from '@fintrack/shared';
import { ValidationPipe } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { ApiException } from './api-exception.js';

/**
 * Field error code of a class-validator rule: `isString` → `IS_STRING`, `maxLength` →
 * `MAX_LENGTH`; a property the DTO does not declare is `UNKNOWN_FIELD`.
 */
export function fieldErrorCode(constraint: string): string {
  if (constraint === 'whitelistValidation') return 'UNKNOWN_FIELD';
  return constraint.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();
}

/**
 * One error per invalid property, keyed by its dotted path (ADR 0017). When several rules fail, the
 * alphabetically first one is reported, so the answer is stable. Never contains submitted values.
 */
export function toFieldErrors(
  errors: readonly ValidationError[],
  parent = '',
): Record<string, FieldError> {
  const result: Record<string, FieldError> = {};
  for (const error of errors) {
    const path = parent === '' ? error.property : `${parent}.${error.property}`;
    const [first] = Object.keys(error.constraints ?? {}).sort();
    if (first !== undefined) result[path] = { code: fieldErrorCode(first), params: {} };
    Object.assign(result, toFieldErrors(error.children ?? [], path));
  }
  return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b, 'en')));
}

/**
 * Global DTO validation (ADR 0017): unknown properties are rejected, values are transformed into
 * the DTO classes, and a failure answers VALIDATION_FAILED with one error code per field.
 */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
    transform: true,
    validationError: { target: false, value: false },
    exceptionFactory: (errors) =>
      new ApiException(400, ErrorCode.VALIDATION_FAILED, {}, toFieldErrors(errors)),
  });
}
