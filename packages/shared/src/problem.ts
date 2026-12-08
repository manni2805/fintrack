import { type ErrorCode, isErrorCode } from './error-code.js';

/** Media type of every API error response (RFC 9457). */
export const PROBLEM_CONTENT_TYPE = 'application/problem+json';

/**
 * Body of every API error response (RFC 9457 problem details, ADR 0017). The web app picks its text
 * by `code` and fills it with `params`; `title` is the English HTTP status text and never carries
 * internal details.
 */
export interface ProblemDetails {
  /** Always `about:blank`: the HTTP status and `code` identify the problem. */
  type: string;
  title: string;
  status: number;
  code: ErrorCode;
  /** Values for the translated text; `{}` when the code needs none. */
  params: Record<string, unknown>;
}

/** One invalid property of a request, as carried by `VALIDATION_FAILED`. */
export interface FieldError {
  /** Dotted path of the property, e.g. `name` or `items.0.amount`. */
  path: string;
  /** Names of the failed rules (class-validator constraint names, e.g. `isInt`, `min`). */
  constraints: string[];
}

/** `params` of a `VALIDATION_FAILED` problem. */
export interface ValidationFailedParams {
  fields: FieldError[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** True if `value` looks like an API error response with a known code. */
export function isProblemDetails(value: unknown): value is ProblemDetails {
  return (
    isRecord(value) &&
    typeof value['type'] === 'string' &&
    typeof value['title'] === 'string' &&
    typeof value['status'] === 'number' &&
    isErrorCode(value['code']) &&
    isRecord(value['params'])
  );
}
