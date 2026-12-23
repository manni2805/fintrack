import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import type { AccountDeletionRequest, HouseholdSummary, MeResponse } from '@fintrack/shared';
import { firstValueFrom } from 'rxjs';
import { ApiError } from '../../core/api/api-error';
import { CsrfService } from '../../core/api/csrf.service';
import { NO_COPY, NO_REPLAY, SKIP_RELOGIN } from '../../core/api/skip-relogin';
import { ReloginService } from '../../core/auth/relogin.service';
import { SessionService, type SignInNote } from '../../core/auth/session.service';
import { OfflineCache } from '../../core/offline/offline-cache';
import { PushBrowser } from '../../core/push/push-browser';
import { StepFailure } from '../mfa/step-errors';

const quietly = () => ({ context: new HttpContext().set(SKIP_RELOGIN, true).set(NO_COPY, true) });

/** Whether the API itself has answered, and not a proxy with its error page or nobody at all. */
const isAnswered = (error: unknown): boolean => error instanceof ApiError && error.code !== null;

const isSignedOut = (error: unknown): boolean => error instanceof ApiError && error.status === 401;

const failure = (key: 'unanswered' | 'notYet' | 'signedInAgain', codeUsed = false) =>
  new StepFailure({ key: `profile.deletion.${key}`, params: {} }, codeUsed);

/**
 * B26 · Deletes the own account and ends the session here: nothing of the user stays in memory or
 * in the offline cache, and A03 says what happened. An expired session opens D02 as elsewhere (E5),
 * but the deletion is not sent again afterwards (`NO_REPLAY`, ADR 0005): the user reads that the
 * account still exists and decides again. The code is gone then, as D02 may have used it up.
 *
 * If the answer gets lost, the account may be gone already. The deletion is never sent again by
 * itself; instead `GET /api/auth/me` tells whether the session, which goes with the account, is
 * still there. The request may also arrive later than that question, so until the API has answered
 * a deletion, every further try asks first, and a missing session does not open D02: nobody could
 * sign in there any more.
 */
@Injectable({ providedIn: 'root' })
export class AccountDeletion {
  private readonly http = inject(HttpClient);
  private readonly csrf = inject(CsrfService);
  private readonly session = inject(SessionService);
  private readonly relogin = inject(ReloginService);
  private readonly router = inject(Router);
  private readonly offlineCache = inject(OfflineCache);
  private readonly push = inject(PushBrowser);
  /** The user whose last deletion got no answer. */
  private unanswered: string | null = null;

  /**
   * Resolves once the session is over here. Throws the `ApiError` of a refusal, or a `StepFailure`
   * that says what is known after a lost answer.
   */
  async delete(body: AccountDeletionRequest): Promise<void> {
    const userId = this.session.user()?.id;
    if (userId === undefined) return;
    const again = this.unanswered === userId;
    if (again && !(await this.isStillThere(userId))) return;
    // Fetched before, so that a failure here does not look like a lost answer.
    await this.csrf.get();
    // Before the answer, which the app may not live to see. If the account stays, the device keeps
    // answers again from the next start on.
    void this.offlineCache.clear();
    try {
      const url = '/api/auth/account/deletion';
      const context = new HttpContext().set(NO_REPLAY, true).set(SKIP_RELOGIN, again);
      await firstValueFrom(this.http.post<null>(url, body, { context }));
    } catch (error) {
      if (again && isSignedOut(error)) return this.leave('maybeDeleted');
      this.unanswered = isAnswered(error) ? null : userId;
      // D02 ended with the same user; otherwise the app has already moved on.
      if (isSignedOut(error) && this.session.user()?.id === userId) {
        throw failure('signedInAgain', true);
      }
      if (this.unanswered === null) throw error;
      if (await this.isStillThere(userId)) throw failure('notYet');
      return;
    }
    await this.leave('deleted');
  }

  /**
   * The names of the shared households that go with the account, because nobody else is in them. Read
   * here and not from `HouseholdsService`: before its list is loaded it does not know how many members
   * a household has, and loading it there would change what the rest of the app shows.
   */
  async householdsWithoutOthers(): Promise<string[]> {
    const context = new HttpContext().set(NO_COPY, true);
    const households = await firstValueFrom(
      this.http.get<HouseholdSummary[]>('/api/households', { context }),
    );
    return households
      .filter(({ isPrivate, memberCount }) => !isPrivate && memberCount === 1)
      .flatMap(({ name }) => name ?? []);
  }

  /** Whether the user is still signed in. If not, the app has moved on once this resolves. */
  private async isStillThere(userId: string): Promise<boolean> {
    let me: MeResponse;
    try {
      me = await firstValueFrom(this.http.get<MeResponse>('/api/auth/me', quietly()));
    } catch (error) {
      if (!isSignedOut(error)) throw failure('unanswered');
      await this.leave('maybeDeleted');
      return false;
    }
    if (me.user.id === userId) return true;
    // Somebody else signed in in another tab: they take over here as after D02.
    await this.relogin.mayRetryAfterCsrfFailure();
    return false;
  }

  private async leave(note: SignInNote): Promise<void> {
    this.unanswered = null;
    this.push.release();
    // Another request may have opened D02 for the session that has just gone.
    this.relogin.discard();
    this.session.endLocally();
    this.session.dropPendingSignIn(note);
    await this.router.navigateByUrl('/login');
  }
}
