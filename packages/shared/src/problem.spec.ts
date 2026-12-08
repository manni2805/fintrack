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
    params: { fields: [{ path: 'name', constraints: ['isString'] }] },
  };

  it('accepts a problem with a known code', () => {
    expect(isProblemDetails(problem)).toBe(true);
  });

  it.each([
    null,
    'NOT_FOUND',
    {},
    { ...problem, code: 'UNKNOWN' },
    { ...problem, status: '400' },
    { ...problem, params: null },
    { ...problem, params: [] },
  ])('rejects %j', (value) => {
    expect(isProblemDetails(value)).toBe(false);
  });

  it('types the field errors of VALIDATION_FAILED', () => {
    expectTypeOf<FieldError>().toEqualTypeOf<{ path: string; constraints: string[] }>();
  });
});
