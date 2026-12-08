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
  /**
   * Field errors of `VALIDATION_FAILED`, keyed by the dotted path of the property (`name`,
   * `items.0.amountCents`). Absent for other problems.
   */
  errors?: Record<string, FieldError>;
}

/** The error of one property (ADR 0017): the web app translates `code` with `params`. */
export interface FieldError {
  /** E.g. `IS_STRING`, `MAX_LENGTH`, `UNKNOWN_FIELD` or a domain code of the endpoint. */
  code: string;
  params: Record<string, unknown>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isFieldErrors = (value: unknown): value is Record<string, FieldError> =>
  isRecord(value) &&
  Object.values(value).every(
    (error) => isRecord(error) && typeof error['code'] === 'string' && isRecord(error['params']),
  );

/** True if `value` looks like an API error response with a known code. */
export function isProblemDetails(value: unknown): value is ProblemDetails {
  return (
    isRecord(value) &&
    typeof value['type'] === 'string' &&
    typeof value['title'] === 'string' &&
    typeof value['status'] === 'number' &&
    isErrorCode(value['code']) &&
    isRecord(value['params']) &&
    (value['errors'] === undefined || isFieldErrors(value['errors']))
  );
}
