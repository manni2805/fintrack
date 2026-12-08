import type { ErrorCode } from '@fintrack/shared';
import { HttpException } from '@nestjs/common';

/** An error answered as problem+json with its own `code` and `params` (ADR 0017). */
export class ApiException extends HttpException {
  constructor(
    status: number,
    readonly code: ErrorCode,
    readonly params: Record<string, unknown> = {},
  ) {
    super(code, status);
  }
}
