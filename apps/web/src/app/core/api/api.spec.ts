import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import { firstValueFrom } from 'rxjs';
import {
  answerCsrf,
  failWith,
  field,
  http,
  problem,
  provideTestApp,
  settle,
} from '../../../testing/test-app';
import { ApiError, toApiError } from './api-error';
import { CsrfService } from './csrf.service';

describe('toApiError', () => {
  const response = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new HttpErrorResponse({ status, error: body, headers: new HttpHeaders(headers) });

  it('reads code, params and field errors of a problem body', () => {
    const error = toApiError(
      response(400, {
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        code: 'VALIDATION_FAILED',
        params: {},
        errors: { password: field('PASSWORD_TOO_SHORT', { min: 12 }) },
      }),
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(400);
    expect(error.code).toBe(ErrorCode.VALIDATION_FAILED);
    expect(error.fieldErrors).toEqual({ password: field('PASSWORD_TOO_SHORT', { min: 12 }) });
  });

  it('reads the waiting time of a 429 from Retry-After', () => {
    const error = toApiError(
      response(
        429,
        { type: 'about:blank', title: 'x', status: 429, code: 'RATE_LIMITED', params: {} },
        { 'Retry-After': '90' },
      ),
    );
    expect(error.code).toBe(ErrorCode.RATE_LIMITED);
    expect(error.retryAfterSeconds).toBe(90);
  });

  it('has no code for a body that is no problem (e.g. a proxy error page)', () => {
    const error = toApiError(response(502, '<html>Bad gateway</html>'));
    expect(error.status).toBe(502);
    expect(error.code).toBeNull();
    expect(error.fieldErrors).toEqual({});
  });

  it('keeps status 0 for a request that never reached the server', () => {
    expect(toApiError(response(0, new ProgressEvent('error'))).status).toBe(0);
  });

  it('passes an ApiError through unchanged', () => {
    const error = new ApiError(404, ErrorCode.NOT_FOUND);
    expect(toApiError(error)).toBe(error);
  });
});

describe('apiInterceptor and CsrfService', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));
  afterEach(() => http().verify());

  const client = () => TestBed.inject(HttpClient);

  it('sends GET requests with credentials and without a CSRF token', async () => {
    const result = firstValueFrom(client().get('/api/config'));
    const request = http().expectOne('/api/config');
    expect(request.request.withCredentials).toBe(true);
    expect(request.request.headers.has('X-CSRF-Token')).toBe(false);
    request.flush({ ok: true });
    await expect(result).resolves.toEqual({ ok: true });
  });

  it('fetches the CSRF token once and sends it on every non-GET request', async () => {
    const first = firstValueFrom(client().post('/api/auth/login', { email: 'a@example.com' }));
    await answerCsrf('token-1');
    const login = http().expectOne('/api/auth/login');
    expect(login.request.headers.get('X-CSRF-Token')).toBe('token-1');
    expect(login.request.withCredentials).toBe(true);
    login.flush({ status: 'signedIn' });
    await first;

    const second = firstValueFrom(client().patch('/api/me', { name: 'x' }));
    await settle();
    http().expectNone('/api/auth/csrf');
    const patch = http().expectOne('/api/me');
    expect(patch.request.headers.get('X-CSRF-Token')).toBe('token-1');
    patch.flush({});
    await second;
  });

  it('uses the new token after a refresh (the session rotated)', async () => {
    const csrf = TestBed.inject(CsrfService);
    const before = csrf.get();
    await answerCsrf('old');
    await expect(before).resolves.toBe('old');

    const refreshed = csrf.refresh();
    await answerCsrf('new');
    await expect(refreshed).resolves.toBe('new');

    const put = firstValueFrom(client().put('/api/auth/password', {}));
    await settle();
    const request = http().expectOne('/api/auth/password');
    expect(request.request.headers.get('X-CSRF-Token')).toBe('new');
    request.flush(null, { status: 204, statusText: 'No Content' });
    await put;
  });

  it('fetches a new token and sends the request once more after 403 CSRF_INVALID', async () => {
    const result = firstValueFrom(client().post('/api/auth/login', {}));
    await answerCsrf('expired');
    failWith('/api/auth/login', 403, ErrorCode.CSRF_INVALID);
    await answerCsrf('fresh');
    const retry = http().expectOne('/api/auth/login');
    expect(retry.request.headers.get('X-CSRF-Token')).toBe('fresh');
    retry.flush(null, { status: 204, statusText: 'No Content' });
    await expect(result).resolves.toBeNull();
  });

  it('gives up after the second CSRF_INVALID', async () => {
    const result = firstValueFrom(client().post('/api/auth/login', {}));
    await answerCsrf('a');
    failWith('/api/auth/login', 403, ErrorCode.CSRF_INVALID);
    await answerCsrf('b');
    failWith('/api/auth/login', 403, ErrorCode.CSRF_INVALID);
    await expect(result).rejects.toMatchObject({ status: 403, code: ErrorCode.CSRF_INVALID });
  });

  it('maps problem responses to ApiError', async () => {
    const result = firstValueFrom(client().get('/api/me/sessions'));
    failWith('/api/me/sessions', 404, ErrorCode.NOT_FOUND);
    const error = await result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404, code: ErrorCode.NOT_FOUND });
  });

  it('reads the problem of a request for a file, whose body arrives as a Blob', async () => {
    const result = firstValueFrom(client().get('/api/file', { responseType: 'blob' }));
    const body = { ...problem(422, ErrorCode.EXPORT_TOO_LARGE), params: { limit: 10, count: 12 } };
    http()
      .expectOne('/api/file')
      .flush(new Blob([JSON.stringify(body)], { type: 'application/problem+json' }), {
        status: 422,
        statusText: 'Error',
        headers: { 'Content-Type': 'application/problem+json', 'Retry-After': '3' },
      });
    await expect(result).rejects.toMatchObject({
      status: 422,
      code: ErrorCode.EXPORT_TOO_LARGE,
      params: { limit: 10, count: 12 },
      retryAfterSeconds: 3,
    });
  });

  it('has no code for a file request whose error body is no problem', async () => {
    const result = firstValueFrom(client().get('/api/file', { responseType: 'blob' }));
    http()
      .expectOne('/api/file')
      .flush(new Blob(['<html>Bad gateway</html>'], { type: 'text/html' }), {
        status: 502,
        statusText: 'Bad Gateway',
      });
    await expect(result).rejects.toMatchObject({ status: 502, code: null });
  });

  it('leaves requests outside /api alone (translation files)', async () => {
    const result = firstValueFrom(client().post('/i18n/de.json', {}));
    const request = http().expectOne('/i18n/de.json');
    expect(request.request.withCredentials).toBe(false);
    expect(request.request.headers.has('X-CSRF-Token')).toBe(false);
    request.flush({});
    await result;
  });

  it('forgets a token request that failed, so the next request asks again', async () => {
    const csrf = TestBed.inject(CsrfService);
    const failed = csrf.get();
    await settle();
    failWith('/api/auth/csrf', 429, ErrorCode.RATE_LIMITED, { headers: { 'Retry-After': '5' } });
    await expect(failed).rejects.toMatchObject({
      code: ErrorCode.RATE_LIMITED,
      retryAfterSeconds: 5,
    });
    const again = csrf.get();
    await answerCsrf('later');
    await expect(again).resolves.toBe('later');
  });
});
