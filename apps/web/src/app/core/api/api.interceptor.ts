import type { HttpEvent, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { ErrorCode } from '@fintrack/shared';
import { type Observable, catchError, from, switchMap, throwError } from 'rxjs';
import { toApiError } from './api-error';
import { CsrfService } from './csrf.service';

const SAFE_METHODS = new Set(['GET', 'HEAD']);

const isApi = (url: string) => url === '/api' || url.startsWith('/api/');

/**
 * FinTrack's one HTTP interceptor for `/api` (ADRs 0012, 0017):
 *
 * - every request goes with credentials (the session is the `HttpOnly` cookie; no token is ever
 *   stored by the app);
 * - every state-changing request carries the CSRF token in `X-CSRF-Token`; after `403
 *   CSRF_INVALID` (e.g. a pre-session that expired while the sign-in page stood open) it fetches a
 *   new token and sends the request once more – the server refused it before doing anything;
 * - an error becomes an `ApiError` with the problem+json code and field errors.
 */
export const apiInterceptor: HttpInterceptorFn = (request, next) => {
  if (!isApi(request.url)) return next(request);
  const csrf = inject(CsrfService);
  const unsafe = !SAFE_METHODS.has(request.method);
  const base = request.clone({ withCredentials: true });

  const send = (): Observable<HttpEvent<unknown>> =>
    unsafe
      ? from(csrf.get()).pipe(
          switchMap((token) => next(base.clone({ setHeaders: { 'X-CSRF-Token': token } }))),
        )
      : next(base);

  const attempt = (retried: { csrf: boolean }): Observable<HttpEvent<unknown>> =>
    send().pipe(
      catchError((thrown: unknown) => {
        const error = toApiError(thrown);
        if (
          unsafe &&
          !retried.csrf &&
          error.status === 403 &&
          error.code === ErrorCode.CSRF_INVALID
        ) {
          csrf.invalidate();
          return attempt({ csrf: true });
        }
        return throwError(() => error);
      }),
    );

  return attempt({ csrf: false });
};
