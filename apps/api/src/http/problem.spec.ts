import { ErrorCode } from '@fintrack/shared';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  MethodNotAllowedException,
  NotFoundException,
  PayloadTooLargeException,
  UnauthorizedException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { describe, expect, it } from 'vitest';
import { ApiException } from './api-exception.js';
import { toProblem } from './problem.js';

describe('toProblem', () => {
  it('keeps the code and params of an ApiException', () => {
    const exception = new ApiException(409, ErrorCode.CSRF_INVALID, { retry: true });
    expect(toProblem(exception)).toEqual({
      type: 'about:blank',
      title: 'Conflict',
      status: 409,
      code: ErrorCode.CSRF_INVALID,
      params: { retry: true },
    });
  });

  it('adds the field errors of an ApiException', () => {
    const errors = { name: { code: 'IS_STRING', params: {} } };
    const exception = new ApiException(400, ErrorCode.VALIDATION_FAILED, {}, errors);
    expect(toProblem(exception)).toEqual({
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
      code: ErrorCode.VALIDATION_FAILED,
      params: {},
      errors,
    });
  });

  it.each([
    [new NotFoundException('Cannot GET /api/x'), 404, 'Not Found', ErrorCode.NOT_FOUND],
    [new UnauthorizedException(), 401, 'Unauthorized', ErrorCode.UNAUTHENTICATED],
    [new ThrottlerException(), 429, 'Too Many Requests', ErrorCode.RATE_LIMITED],
    [new BadRequestException('detail'), 400, 'Bad Request', ErrorCode.BAD_REQUEST],
    [new ForbiddenException(), 403, 'Forbidden', ErrorCode.BAD_REQUEST],
    [new MethodNotAllowedException(), 405, 'Method Not Allowed', ErrorCode.BAD_REQUEST],
    [new PayloadTooLargeException(), 413, 'Payload Too Large', ErrorCode.BAD_REQUEST],
    [new HttpException('upstream', 502), 500, 'Internal Server Error', ErrorCode.INTERNAL_ERROR],
  ])('maps %s to %i %s', (exception, status, title, code) => {
    expect(toProblem(exception)).toEqual({ type: 'about:blank', title, status, code, params: {} });
  });

  it.each([
    ['malformed JSON', { type: 'entity.parse.failed', status: 400 }, 400],
    ['a body over the limit', { type: 'entity.too.large', status: 413 }, 413],
    ['an unsupported charset', { type: 'charset.unsupported', status: 415 }, 415],
  ])('maps the body parser error for %s to BAD_REQUEST', (_name, error, status) => {
    const parserError = Object.assign(new SyntaxError('Unexpected token } in JSON'), error, {
      expose: true,
    });
    expect(toProblem(parserError)).toMatchObject({
      status,
      code: ErrorCode.BAD_REQUEST,
      params: {},
    });
  });

  it.each([new Error('database exploded'), 'a string', null, undefined])(
    'maps anything else (%s) to INTERNAL_ERROR without details',
    (error) => {
      expect(toProblem(error)).toEqual({
        type: 'about:blank',
        title: 'Internal Server Error',
        status: 500,
        code: ErrorCode.INTERNAL_ERROR,
        params: {},
      });
    },
  );
});
