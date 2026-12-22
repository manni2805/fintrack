import { ErrorCode } from '@fintrack/shared';
import { type ArgumentsHost, Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { redactSensitive } from '../logging/redact.js';
import { ApiException } from './api-exception.js';
import { ProblemDetailsFilter } from './problem-details.filter.js';

/** A response that records what the filter sends. */
function fakeResponse() {
  const response = {
    headersSent: false,
    headers: {} as Record<string, string>,
    statusCode: 0,
    body: '',
    setHeader(name: string, value: string) {
      response.headers[name] = value;
      return response;
    },
    status(code: number) {
      response.statusCode = code;
      return response;
    },
    type() {
      return response;
    },
    send(body: string) {
      response.body = body;
      return response;
    },
  };
  return response;
}

function answer(exception: unknown) {
  const response = fakeResponse();
  const host = {
    switchToHttp: () => ({ getResponse: () => response }),
  } as unknown as ArgumentsHost;
  new ProblemDetailsFilter().catch(exception, host);
  return response;
}

describe('ProblemDetailsFilter logging (ADR 0019)', () => {
  let error: MockInstance;
  let warn: MockInstance;

  beforeEach(() => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs an expected server error as one warning with status and code only, neither masked', () => {
    const exception = new ApiException(
      503,
      ErrorCode.EXPORT_BUSY,
      { detail: 'request value' },
      undefined,
      { 'Retry-After': '15' },
    );
    const response = answer(exception);
    expect(warn).toHaveBeenCalledTimes(1);
    const [message, params] = warn.mock.calls[0] ?? [];
    expect(message).toBe('Answered with an expected server error');
    // As the log writes it: it masks a field called `code`.
    expect(redactSensitive(params)).toEqual({ status: 503, errorCode: ErrorCode.EXPORT_BUSY });
    expect(error).not.toHaveBeenCalled();
    expect(response.statusCode).toBe(503);
    expect(response.headers).toEqual({ 'Retry-After': '15' });
    expect(JSON.parse(response.body)).toMatchObject({ code: ErrorCode.EXPORT_BUSY });
  });

  it('logs any other error as unexpected, with its name and stack frames', () => {
    const response = answer(new Error('internal detail'));
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(
      'Unexpected error',
      expect.objectContaining({ errorName: 'Error', stack: expect.any(Array) as unknown }),
    );
    expect(warn).not.toHaveBeenCalled();
    expect(response.statusCode).toBe(500);
    expect(JSON.parse(response.body)).toMatchObject({ code: ErrorCode.INTERNAL_ERROR });
  });

  it('logs nothing for a client error', () => {
    const response = answer(new ApiException(429, ErrorCode.RATE_LIMITED));
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(response.statusCode).toBe(429);
  });
});
