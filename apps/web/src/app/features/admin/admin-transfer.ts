import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { type AdminTransferRequest, ErrorCode } from '@fintrack/shared';
import { AdminService } from '../../core/admin/admin.service';
import { ApiError, SessionOverError } from '../../core/api/api-error';
import { CsrfService } from '../../core/api/csrf.service';
import { HOME_URL, SessionService } from '../../core/auth/session.service';
import { StepFailure } from '../mfa/step-errors';

const failure = (key: 'notYet' | 'unanswered' | 'signedInAgain') =>
  // The code may be used up, by the transfer or in D02.
  new StepFailure({ key: `admin.transfer.${key}`, params: {} }, true);

/**
 * B38 · Gives the role of the administrator to somebody else and takes over the new session that
 * comes with the answer, as after a password change.
 *
 * The transfer is never sent again by itself, neither after D02 nor after a lost answer. Then
 * `GET /api/auth/me` tells whether the user still has the role; if the new session never arrived, it
 * opens D02 first. The request may also arrive later than that question, so until the API has answered
 * a transfer, every further try asks first.
 */
@Injectable({ providedIn: 'root' })
export class AdminTransfer {
  private readonly admin = inject(AdminService);
  private readonly csrf = inject(CsrfService);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  /** The user whose last transfer got no answer. */
  private unanswered: string | null = null;

  /**
   * `true`: the role has moved. `false`: it was gone already, and the session says so. Throws the
   * `ApiError` of a refusal, a `StepFailure` that says what is known, or a `SessionOverError` if
   * somebody else is here now.
   */
  async transfer(request: AdminTransferRequest): Promise<boolean> {
    const userId = this.session.user()?.id ?? null;
    if (userId !== null && this.unanswered === userId && !(await this.stillHasRole(userId))) {
      return this.settled();
    }
    // Fetched before, so that a failure here does not look like a lost answer.
    await this.csrf.get();
    try {
      await this.admin.transfer(request);
    } catch (error) {
      if (!(error instanceof ApiError) || error instanceof SessionOverError) throw error;
      this.unanswered = error.code === null ? userId : null;
      if (error.code === null) {
        if (await this.stillHasRole(userId)) throw failure('notYet');
        return this.settled();
      }
      // A `403` has read the session again.
      await this.expectSameUser(userId);
      if (!this.hasRole()) return false;
      if (error.code === ErrorCode.UNAUTHENTICATED) throw failure('signedInAgain');
      throw error;
    }
    this.unanswered = null;
    await this.takeOverSession(userId);
    return true;
  }

  private hasRole(): boolean {
    return this.session.user()?.isInstanceAdmin === true;
  }

  /**
   * Somebody else may have signed in in another tab: the role that they have or lack says nothing
   * about this transfer. They take over here as after D02.
   */
  private async expectSameUser(userId: string | null): Promise<void> {
    if ((this.session.user()?.id ?? null) === userId) return;
    this.csrf.invalidate();
    await this.router.navigateByUrl(HOME_URL);
    throw new SessionOverError(new ApiError(401, null));
  }

  private async stillHasRole(userId: string | null): Promise<boolean> {
    try {
      await this.session.refresh();
      await this.expectSameUser(userId);
    } catch (error) {
      throw error instanceof SessionOverError ? error : failure('unanswered');
    }
    return this.hasRole();
  }

  /** The role is gone after a lost answer; the token may be that of the session before. */
  private async settled(): Promise<true> {
    this.unanswered = null;
    await this.csrf.refresh().catch(() => undefined);
    return true;
  }

  private async takeOverSession(userId: string | null): Promise<void> {
    try {
      await this.csrf.refresh();
      await this.session.refresh();
      await this.expectSameUser(userId);
    } catch (error) {
      if (error instanceof SessionOverError) throw error;
      // The answer has said it: the role is gone, whether or not the user can be read now.
      const user = this.session.user();
      if (user) this.session.updateUser({ ...user, isInstanceAdmin: false });
    }
  }
}
