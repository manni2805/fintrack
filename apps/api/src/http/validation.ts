import { ErrorCode, type FieldError, type ValidationFailedParams } from '@fintrack/shared';
import { ValidationPipe } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { ApiException } from './api-exception.js';

/** Flattens class-validator errors to one entry per invalid property, with rule names only. */
export function toFieldErrors(errors: readonly ValidationError[], parent = ''): FieldError[] {
  return errors.flatMap((error) => {
    const path = parent === '' ? error.property : `${parent}.${error.property}`;
    const own: FieldError[] = error.constraints
      ? [{ path, constraints: Object.keys(error.constraints).sort() }]
      : [];
    return [...own, ...toFieldErrors(error.children ?? [], path)];
  });
}

/**
 * Global DTO validation (ADR 0017): unknown properties are rejected, values are transformed into
 * the DTO classes, and a failure answers VALIDATION_FAILED with the failed rules per field – never
 * the submitted values. Fields are sorted by path.
 */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
    transform: true,
    validationError: { target: false, value: false },
    exceptionFactory: (errors) => {
      const fields = toFieldErrors(errors).sort((a, b) => a.path.localeCompare(b.path, 'en'));
      const params: ValidationFailedParams = { fields };
      return new ApiException(400, ErrorCode.VALIDATION_FAILED, { ...params });
    },
  });
}
