import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  ErrorCode,
  PROBLEM_CONTENT_TYPE,
  type FieldError,
  type ProblemDetails,
  isProblemDetails,
} from './index.js';

describe('PROBLEM_CONTENT_TYPE', () => {
  it('is the media type of RFC 9457', () => {
    expect(PROBLEM_CONTENT_TYPE).toBe('application/problem+json');
  });
});

describe('isProblemDetails', () => {
  const problem: ProblemDetails = {
    type: 'about:blank',
    title: 'Bad Request',
    status: 400,
    code: ErrorCode.VALIDATION_FAILED,
    params: {},
    errors: { name: { code: 'IS_STRING', params: {} } },
  };

  it('accepts a problem with a known code', () => {
    expect(isProblemDetails(problem)).toBe(true);
  });

  it('accepts a problem without field errors', () => {
    expect(isProblemDetails({ ...problem, errors: undefined })).toBe(true);
  });

  it.each([
    null,
    'NOT_FOUND',
    {},
    { ...problem, code: 'UNKNOWN' },
    { ...problem, status: '400' },
    { ...problem, params: null },
    { ...problem, params: [] },
    { ...problem, errors: [] },
    { ...problem, errors: { name: 'IS_STRING' } },
  ])('rejects %j', (value) => {
    expect(isProblemDetails(value)).toBe(false);
  });

  it('types the field errors as code and params per field (ADR 0017)', () => {
    expectTypeOf<FieldError>().toEqualTypeOf<{ code: string; params: Record<string, unknown> }>();
    expectTypeOf<ProblemDetails['errors']>().toEqualTypeOf<
      Record<string, FieldError> | undefined
    >();
  });
});
