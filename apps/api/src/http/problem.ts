import { STATUS_CODES } from 'node:http';
import { ErrorCode, type ProblemDetails } from '@fintrack/shared';
import { HttpException } from '@nestjs/common';
import { ApiException } from './api-exception.js';

/** Codes for Nest's own HTTP exceptions; any other 4xx is BAD_REQUEST. */
const CODE_BY_STATUS: Readonly<Record<number, ErrorCode>> = {
  401: ErrorCode.UNAUTHENTICATED,
  404: ErrorCode.NOT_FOUND,
  429: ErrorCode.RATE_LIMITED,
};

const problem = (
  status: number,
  code: ErrorCode,
  params: Record<string, unknown> = {},
): ProblemDetails => ({
  type: 'about:blank',
  title: STATUS_CODES[status] ?? 'Error',
  status,
  code,
  params,
});

const internalError = () => problem(500, ErrorCode.INTERNAL_ERROR);

/** A client error raised by Express's body parser (malformed JSON, body too large, …). */
function bodyParserStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const { status, expose, type } = error as { status?: unknown; expose?: unknown; type?: unknown };
  const isClientError = typeof status === 'number' && status >= 400 && status < 500;
  return isClientError && expose === true && typeof type === 'string' ? status : undefined;
}

/**
 * The problem+json body for anything thrown while handling a request. Only the status, the code and
 * the params and field errors of an ApiException reach the client: never a message, a stack or a driver error.
 */
export function toProblem(error: unknown): ProblemDetails {
  if (error instanceof ApiException) {
    const body = problem(error.getStatus(), error.code, error.params);
    return error.errors === undefined ? body : { ...body, errors: error.errors };
  }
  if (error instanceof HttpException) {
    const status = error.getStatus();
    if (status < 400 || status >= 500) return internalError();
    return problem(status, CODE_BY_STATUS[status] ?? ErrorCode.BAD_REQUEST);
  }
  const parserStatus = bodyParserStatus(error);
  if (parserStatus !== undefined) return problem(parserStatus, ErrorCode.BAD_REQUEST);
  return internalError();
}
