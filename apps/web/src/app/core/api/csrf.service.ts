import { HttpBackend, HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { CsrfResponse } from '@fintrack/shared';
import { firstValueFrom } from 'rxjs';
import { toApiError } from './api-error';

export const CSRF_URL = '/api/auth/csrf';

/**
 * The synchronizer token of the current (pre-)session (ADR 0012), kept in memory only – never in
 * `localStorage` or `sessionStorage`. `GET /api/auth/csrf` creates a pre-session when there is no
 * session, so the forms before sign-in have a token too. The session, and with it the token,
 * changes on sign-in, sign-up, setup and password change: call `refresh()` after those, and
 * `invalidate()` after sign-out.
 */
@Injectable({ providedIn: 'root' })
export class CsrfService {
  // Past the interceptors: the token request itself needs no token and no re-login.
  private readonly http = new HttpClient(inject(HttpBackend));
  private token: Promise<string> | null = null;

  /** The token, fetched once and then reused by every tab of the session. */
  get(): Promise<string> {
    this.token ??= this.fetch();
    return this.token;
  }

  /** Fetches the token of a new session. */
  refresh(): Promise<string> {
    this.token = null;
    return this.get();
  }

  /** Forgets the token; the next state-changing request fetches a new one. */
  invalidate(): void {
    this.token = null;
  }

  private fetch(): Promise<string> {
    const request: Promise<string> = firstValueFrom(
      this.http.get<CsrfResponse>(CSRF_URL, { withCredentials: true }),
    ).then(
      (response) => response.csrfToken,
      (error: unknown) => {
        // A failed request is not cached: the next call asks again.
        if (this.token === request) this.token = null;
        throw toApiError(error);
      },
    );
    return request;
  }
}
