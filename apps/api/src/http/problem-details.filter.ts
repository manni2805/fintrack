import { PROBLEM_CONTENT_TYPE } from '@fintrack/shared';
import { type ArgumentsHost, Catch, type ExceptionFilter, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { ApiException } from './api-exception.js';
import { toProblem } from './problem.js';

/**
 * Answers every error as `application/problem+json` (RFC 9457, ADR 0017). Unexpected errors are
 * logged without their message (ADR 0019), because PostgreSQL and TypeORM messages quote values of
 * the request; the client gets INTERNAL_ERROR without details.
 */
const SQLSTATE = /^[0-9A-Z]{5}$/;

/** The SQLSTATE of a database error (`QueryFailedError.driverError.code` or the pg error's own). */
function sqlStateOf(error: Error): string | undefined {
  const { code, driverError } = error as { code?: unknown; driverError?: { code?: unknown } };
  for (const candidate of [driverError?.code, code]) {
    if (typeof candidate === 'string' && SQLSTATE.test(candidate)) return candidate;
  }
  return undefined;
}

/**
 * What is logged about an unexpected error: its name, the SQLSTATE of a database error and the
 * stack frames. Never the message, which can quote request values (`invalid input syntax for type
 * uuid: "…"`) – the stack's first lines repeat it, so only the `at …` frames are kept.
 */
export function describeError(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) return { errorName: typeof error };
  const frames = (error.stack ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('at '));
  const sqlState = sqlStateOf(error);
  return { errorName: error.name, ...(sqlState === undefined ? {} : { sqlState }), stack: frames };
}

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Http');

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const problem = toProblem(exception);
    // A deliberate 5xx (ApiException, e.g. MAIL_DELIVERY_FAILED) was logged where it was decided.
    if (problem.status >= 500 && !(exception instanceof ApiException)) {
      this.logger.error('Unexpected error', describeError(exception));
    }
    if (response.headersSent) return;
    if (exception instanceof ApiException) {
      for (const [name, value] of Object.entries(exception.headers))
        response.setHeader(name, value);
    }
    response.status(problem.status).type(PROBLEM_CONTENT_TYPE).send(JSON.stringify(problem));
  }
}
