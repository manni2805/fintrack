import { HttpErrorResponse } from '@angular/common/http';
// From their own entry points: the barrel would pull every shared module that any lazy page uses
// into the initial bundle. The same goes for the other files that start with the app.
import type { ErrorCode } from '@fintrack/shared/error-code';
import { type FieldError, isProblemDetails } from '@fintrack/shared/problem';

/**
 * A failed API request as the pages see it (ADR 0017): the HTTP status, the error code of the
 * problem+json body (`null` when the body is none, e.g. a proxy error page), its parameters, the
 * field errors keyed by property, and the waiting time of a `429`. Status 0 means the request never
 * reached the server. Never contains the request body, so a password cannot end up in a log.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | null,
    readonly params: Record<string, unknown> = {},
    readonly fieldErrors: Record<string, FieldError> = {},
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(code ? `${status} ${code}` : `HTTP ${status}`);
    this.name = 'ApiError';
  }
}

/**
 * What a request fails with once the session it was sent in is over here: the user signed out or
 * discarded the input in D02, or another user has taken over. The user is on another page by then,
 * so there is nothing to say about it. Status and code stay those of the answer, if there was one.
 */
export class SessionOverError extends ApiError {
  constructor({ status, code, params, fieldErrors, retryAfterSeconds }: ApiError) {
    super(status, code, params, fieldErrors, retryAfterSeconds);
    this.name = 'SessionOverError';
  }
}

/** Whether a caught error is the API's problem with this code. */
export const hasErrorCode = (error: unknown, code: ErrorCode): boolean =>
  error instanceof ApiError && error.code === code;

/** What a proxy says in place of a FinTrack that is not running, and Angular's service worker offline. */
const PROXY_STATUSES = new Set([502, 503, 504]);

/**
 * Whether FinTrack has not answered at all: there is no connection, or only a proxy has answered. An
 * error of the API itself, whatever its status, has a code.
 */
export const isUnanswered = (error: unknown): boolean =>
  error instanceof ApiError &&
  (error.status === 0 || (error.code === null && PROXY_STATUSES.has(error.status)));

/** Turns what an HTTP call threw into an `ApiError`; an `ApiError` passes through unchanged. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (!(error instanceof HttpErrorResponse)) return new ApiError(0, null);
  const body: unknown = error.error;
  const retryAfter = retryAfterSeconds(error.headers?.get('Retry-After') ?? null);
  if (!isProblemDetails(body)) return new ApiError(error.status, null, {}, {}, retryAfter);
  return new ApiError(error.status, body.code, body.params, body.errors ?? {}, retryAfter);
}

/**
 * A request for a file (`responseType: 'blob'`) gets its error body as a `Blob` too: this reads it,
 * so that `toApiError()` finds the problem in it. Anything else is returned unchanged; a body that
 * is no JSON becomes none.
 */
export async function readFileError(error: unknown): Promise<unknown> {
  if (!(error instanceof HttpErrorResponse) || !(error.error instanceof Blob)) return error;
  let body: unknown = null;
  try {
    body = JSON.parse(await error.error.text());
  } catch {
    // E.g. the error page of a proxy.
  }
  return new HttpErrorResponse({
    error: body,
    headers: error.headers,
    status: error.status,
    statusText: error.statusText,
    url: error.url ?? undefined,
  });
}

/** `Retry-After` in whole seconds: a number of seconds or an HTTP date; `null` when absent. */
export function retryAfterSeconds(value: string | null, now = Date.now()): number | null {
  if (value === null || value.trim() === '') return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, Math.ceil(seconds));
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, Math.ceil((date - now) / 1000));
}
