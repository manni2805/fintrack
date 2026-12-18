import type { HttpEvent, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { ErrorCode } from '@fintrack/shared/error-code';
import {
  type Observable,
  catchError,
  finalize,
  from,
  mergeMap,
  switchMap,
  takeUntil,
  throwError,
} from 'rxjs';
import { ReloginService } from '../auth/relogin.service';
import { SessionService } from '../auth/session.service';
import { ApiError, SessionOverError, readFileError, toApiError } from './api-error';
import { CsrfService } from './csrf.service';
import { RunningWrites } from './running-writes';
import { NO_REPLAY, SKIP_RELOGIN } from './skip-relogin';

const SAFE_METHODS = new Set(['GET', 'HEAD']);

const isApi = (url: string) => url === '/api' || url.startsWith('/api/');

/**
 * FinTrack's one HTTP interceptor for `/api` (ADRs 0012, 0017, 0005):
 *
 * - every request goes with credentials (the session is the `HttpOnly` cookie; no token is ever
 *   stored by the app);
 * - every state-changing request carries the CSRF token in `X-CSRF-Token`; after `403
 *   CSRF_INVALID` (e.g. a pre-session that expired while the sign-in page stood open) it fetches a
 *   new token and sends the request once more – the server refused it before doing anything. For a
 *   signed-in user it first checks that the cookie still belongs to that user (another tab may have
 *   signed in someone else), so input never lands in a different account;
 * - when the session ends here or another user takes over, the app no longer waits for an answer: the
 *   request is cancelled and fails with a `401` without a code. So no service has to check whether
 *   an answer still belongs to the user it would store it for. Steps of the session itself
 *   (`SKIP_RELOGIN`) go on;
 * - whatever a request fails with once its session is over, cancelled or not, is a
 *   `SessionOverError`: the caller shows nothing for it;
 * - an error becomes an `ApiError` with the problem+json code and field errors, also for a request
 *   of a file, whose error body arrives as a `Blob`;
 * - `401 UNAUTHENTICATED` of a signed-in user opens the re-login dialog D02 and sends the same
 *   request again once the same user signed in again; the caller keeps waiting meanwhile, so the
 *   form's input stays where it is – in the component's memory. With `NO_REPLAY` the caller gets the
 *   `401` instead.
 */
export const apiInterceptor: HttpInterceptorFn = (request, next) => {
  if (!isApi(request.url)) return next(request);
  const csrf = inject(CsrfService);
  const relogin = inject(ReloginService);
  const writes = inject(RunningWrites);
  const unsafe = !SAFE_METHODS.has(request.method);
  const base = request.clone({ withCredentials: true });
  const ofSession = !request.context.get(SKIP_RELOGIN);
  const session = inject(SessionService);
  const userId = session.user()?.id;
  const ended = session.ended.pipe(mergeMap(() => throwError(() => new ApiError(401, null))));

  const send = (): Observable<HttpEvent<unknown>> => {
    const sent = unsafe
      ? from(csrf.get()).pipe(
          switchMap((token) => next(base.clone({ setHeaders: { 'X-CSRF-Token': token } }))),
        )
      : next(base);
    const read =
      request.responseType === 'blob'
        ? sent.pipe(
            catchError((thrown: unknown) =>
              from(readFileError(thrown)).pipe(switchMap((error) => throwError(() => error))),
            ),
          )
        : sent;
    return ofSession ? read.pipe(takeUntil(ended)) : read;
  };

  const attempt = (retried: { csrf: boolean; relogin: boolean }): Observable<HttpEvent<unknown>> =>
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
          return from(relogin.mayRetryAfterCsrfFailure()).pipe(
            switchMap((again) =>
              again ? attempt({ ...retried, csrf: true }) : throwError(() => error),
            ),
          );
        }
        if (
          error.status === 401 &&
          error.code === ErrorCode.UNAUTHENTICATED &&
          !retried.relogin &&
          ofSession
        ) {
          return from(relogin.handle()).pipe(
            switchMap((again) =>
              again && !request.context.get(NO_REPLAY)
                ? attempt({ csrf: false, relogin: true })
                : throwError(() => error),
            ),
          );
        }
        return throwError(() => error);
      }),
    );

  const answer = attempt({ csrf: false, relogin: false }).pipe(
    catchError((error: unknown) => {
      const over = ofSession && userId !== undefined && session.user()?.id !== userId;
      return throwError(() => (over ? new SessionOverError(toApiError(error)) : error));
    }),
  );
  if (!unsafe) return answer;
  writes.begin();
  return answer.pipe(finalize(() => writes.end()));
};
