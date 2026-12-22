import {
  HttpErrorResponse,
  type HttpEvent,
  type HttpInterceptorFn,
  HttpResponse,
} from '@angular/common/http';
import { inject } from '@angular/core';
import {
  EMPTY,
  type Observable,
  catchError,
  from,
  merge,
  mergeMap,
  of,
  switchMap,
  takeWhile,
  tap,
  throwError,
  timer,
} from 'rxjs';
import { isUnanswered, toApiError } from '../api/api-error';
import { NO_COPY } from '../api/skip-relogin';
import { Reconnect } from '../auth/reconnect';
import { SessionService } from '../auth/session.service';
import { CLOCK } from '../clock';
import { Connectivity } from '../network/connectivity';
import { DataAge } from './data-age';
import { OfflineCache } from './offline-cache';
import { isKeptEndpoint, keyOf } from './offline-endpoints';

/** After this time without an answer, data from the device is shown if there is any. */
export const NO_ANSWER_AFTER_MS = 8_000;

const ME = '/api/auth/me';
/** What the start of the app reads: `SessionService` itself falls back to the stored user. */
const START = new Set([ME, '/api/config']);

/** As a request that never reached a server. */
const silence = (url: string) => new HttpErrorResponse({ status: 0, statusText: 'No answer', url });

/**
 * Keeps the answers that the pages read and gives them back when FinTrack does not answer (ADR 0014,
 * 0028). It stands behind `apiInterceptor`, so it sees every request as it is sent, and what it
 * answers is dropped like any late answer once the session is over.
 *
 * - The network always comes first, and an answer is never replaced, whatever it says. A `401`
 *   deletes everything that is kept, `403` and `404` the answers of that address and below it, and so
 *   does deleting a record.
 * - No answer means: no connection, `502`, `503` or `504` of a proxy, or silence for a while – the
 *   last only where the device has something to show instead.
 * - While FinTrack counts as unreachable, what is kept is given at once. Everything else is sent only
 *   after `Reconnect` has checked who is signed in, so that a session that has changed meanwhile never
 *   answers into the pages of the stored user.
 */
export const offlineInterceptor: HttpInterceptorFn = (request, next) => {
  if (!request.url.startsWith('/api/')) return next(request);
  const cache = inject(OfflineCache);
  const connectivity = inject(Connectivity);
  const [path = ''] = request.url.split('?');

  /** What every answer of the API says, also to a write. */
  const heard = (status: number) => {
    if (status === 401) void cache.clear();
    connectivity.heard();
  };

  if (request.method !== 'GET' || request.responseType !== 'json') {
    const lease = cache.lease;
    return next(request).pipe(
      tap({
        next: (event) => {
          if (!(event instanceof HttpResponse)) return;
          heard(event.status);
          if (request.method === 'DELETE') cache.remove(lease, path);
        },
        error: (thrown: unknown) => {
          const error = toApiError(thrown);
          if (!isUnanswered(error)) heard(error.status);
        },
      }),
    );
  }

  const age = inject(DataAge);
  const now = inject(CLOCK);
  const reconnect = inject(Reconnect);
  const session = inject(SessionService);
  const key = keyOf(request.urlWithParams);
  const kept = isKeptEndpoint(path) && !request.context.get(NO_COPY);

  /** The kept answer, or `otherwise` if there is none. */
  const copyOr = (
    otherwise: () => Observable<HttpEvent<unknown>>,
  ): Observable<HttpEvent<unknown>> =>
    from(kept ? cache.find(cache.lease, key) : Promise.resolve(null)).pipe(
      switchMap((found) => {
        if (!found) return otherwise();
        age.shown(key, found.at);
        return of(new HttpResponse({ status: 200, url: path, body: found.body }));
      }),
    );
  const missing = (thrown: unknown) => {
    age.missing(key);
    return throwError(() => thrown);
  };

  const send = (): Observable<HttpEvent<unknown>> => {
    const lease = cache.lease;
    const answers = next(request).pipe(
      tap((event) => {
        if (!(event instanceof HttpResponse)) return;
        heard(event.status);
        age.shown(key, now().getTime());
        if (kept) cache.keep(lease, key, event.body);
      }),
    );
    const tooLong = timer(NO_ANSWER_AFTER_MS).pipe(
      switchMap(async () =>
        START.has(path) ? cache.hasSession() : kept && (await cache.find(lease, key)) !== null,
      ),
      mergeMap((instead) => (instead ? throwError(() => silence(path)) : EMPTY)),
    );
    return merge(answers, cache.available ? tooLong : EMPTY).pipe(
      // The first answer ends the wait.
      takeWhile((event) => !(event instanceof HttpResponse), true),
      catchError((thrown: unknown) => {
        const error = toApiError(thrown);
        if (!isUnanswered(error)) {
          heard(error.status);
          if (error.status === 403 || error.status === 404) cache.remove(lease, path);
          return throwError(() => thrown);
        }
        // Before the sign-in there is nothing to protect or to show: the page offers to try again.
        if (session.user() && !request.context.get(NO_COPY)) connectivity.lost();
        return copyOr(() => missing(thrown));
      }),
    );
  };

  if (connectivity.reachable() || cache.lease === null || START.has(path)) return send();
  const checked = reconnect.check();
  return copyOr(() =>
    from(checked).pipe(switchMap((reached) => (reached ? send() : missing(silence(path))))),
  );
};
