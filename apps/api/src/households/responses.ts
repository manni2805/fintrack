import { problemResponse } from '../openapi/problem-response.js';

/** OpenAPI problem responses shared by the household controllers. */
export const unauthenticated = problemResponse('UNAUTHENTICATED');
export const csrfInvalid = problemResponse('CSRF_INVALID');
export const notFoundResponse = problemResponse(
  'NOT_FOUND: no such household, or the user is not a member (never 403).',
);
export const forbiddenResponse = problemResponse(
  'FORBIDDEN: the user is a member but may not do this (ADR 0011); CSRF_INVALID.',
);
