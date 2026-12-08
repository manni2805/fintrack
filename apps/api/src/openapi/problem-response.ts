import { PROBLEM_CONTENT_TYPE } from '@fintrack/shared';

/** Name of the ProblemDetails schema in the OpenAPI components (openapi.ts defines it). */
export const PROBLEM_DETAILS_SCHEMA_NAME = 'ProblemDetails';

/** A problem+json response for `@ApiResponse`, e.g. `@ApiResponse({ status: 429, ...problemResponse('…') })`. */
export const problemResponse = (description: string) => ({
  description,
  content: {
    [PROBLEM_CONTENT_TYPE]: {
      schema: { $ref: `#/components/schemas/${PROBLEM_DETAILS_SCHEMA_NAME}` },
    },
  },
});
