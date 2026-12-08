import type { ErrorCode, FieldError } from '@fintrack/shared';
import { HttpException } from '@nestjs/common';

/**
 * An error answered as problem+json with its own `code`, `params` and field `errors` (ADR 0017),
 * plus response headers such as `Retry-After`.
 */
export class ApiException extends HttpException {
  constructor(
    status: number,
    readonly code: ErrorCode,
    readonly params: Record<string, unknown> = {},
    readonly errors?: Record<string, FieldError>,
    readonly headers: Readonly<Record<string, string>> = {},
  ) {
    super(code, status);
  }
}
