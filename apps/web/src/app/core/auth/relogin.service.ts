import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared/error-code';
import { hasErrorCode } from '../api/api-error';
import { HOME_URL, SessionService, type SignInNote } from './session.service';

/**
 * E5 (ADR 0005): when a request of a signed-in user answers `401`, the session expired. The API
 * interceptor asks `handle()` and keeps the request waiting; the dialog D02 (`ReloginDialog`)
 * opens over the page or sheet, whose input stays in the component's memory – never on the device.
 *
 * - The same user signs in again: `handle()` resolves `true` and the interceptor sends every waiting
 *   request again (a read as well as a save; a read has no input but sending it again lets the page
 *   carry on).
 * - A different user signs in: the waiting requests fail, the input is dropped (open sheets close
 *   on `SessionService.ended`), the offline cache is cleared and the start page opens.
 * - Discard input: the waiting requests fail, the session ends here and A03 opens.
 * - With a second factor (ADR 0024) the dialog asks for the code before any of this happens. If the
 *   instance requires a factor that this account does not have yet, setting it up does not fit into
 *   a dialog: the session ends here as with Discard input, and A03
 *   says why. The same goes for an account that was deactivated meanwhile (ADR 0030).
 *
 * The read-only e-mail of D02 makes a different user rare here; the same path also handles a user
 * change in another tab, found after `403 CSRF_INVALID` (`mayRetryAfterCsrfFailure()`).
 */
@Injectable({ providedIn: 'root' })
export class ReloginService {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly emailState = signal<string | null>(null);
  private userId: string | null = null;
  private waiting: Promise<boolean> | null = null;
  private finish: (again: boolean) => void = () => undefined;

  /** The e-mail of the expired session while the dialog is open, otherwise `null`. */
  readonly email = this.emailState.asReadonly();
  readonly open = computed(() => this.emailState() !== null);
  /** The password was right and a code is missing. */
  readonly needsCode = computed(() => this.session.pendingStep() === 'mfaRequired');

  /**
   * Called by the interceptor for a `401`: resolves `true` when the request may be sent again.
   * Without a signed-in user (sign-in pages, start) there is nothing to restore: `false` at once.
   */
  handle(): Promise<boolean> {
    if (this.waiting) return this.waiting;
    const user = this.session.user();
    if (!user) return Promise.resolve(false);
    this.userId = user.id;
    this.emailState.set(user.email);
    this.waiting = new Promise<boolean>((resolve) => (this.finish = resolve));
    return this.waiting;
  }

  /**
   * Signs in with the e-mail of the expired session. Throws the `ApiError` of a failed sign-in
   * (wrong password, `429`), and the dialog stays open; a deactivated account ends the session here.
   */
  async signIn(password: string): Promise<void> {
    const email = this.emailState();
    if (email === null) return;
    let status: Awaited<ReturnType<SessionService['signIn']>>;
    try {
      status = await this.session.signIn(email, password);
    } catch (error) {
      if (!hasErrorCode(error, ErrorCode.ACCOUNT_DEACTIVATED)) throw error;
      // There is nothing to carry on with, and what this device keeps must go.
      return this.endSession('deactivated');
    }
    if (status === 'signedIn') await this.finishSignIn();
    if (status === 'mfaEnrolmentRequired') this.endSession('required');
  }

  /**
   * The second step. Throws the `ApiError` of a refused code; after `MFA_SIGN_IN_EXPIRED` the dialog
   * asks for the password again.
   */
  async verifyCode(code: string): Promise<void> {
    try {
      await this.session.verifyCode(code);
    } catch (error) {
      // The dialog says itself that the sign-in expired; the note and the address are for A03.
      this.session.takeSignInNote();
      this.session.takeSignInEmail();
      throw error;
    }
    await this.finishSignIn();
  }

  /**
   * Called by the interceptor after `403 CSRF_INVALID`: resolves `true` when the request may be
   * sent again with a new token – never into the account of a different user, who took over the
   * cookie in another tab; then the start page opens.
   */
  async mayRetryAfterCsrfFailure(): Promise<boolean> {
    const result = await this.session.checkUserAfterCsrfFailure();
    if (result === 'other-user') await this.router.navigateByUrl(HOME_URL);
    return result === 'retry';
  }

  /** Drops the waiting requests and their input, ends the session here and opens A03. */
  discard(): void {
    if (this.open()) this.endSession(null);
  }

  /** Signed in again: the same user carries on, a different one starts at the start page. */
  private async finishSignIn(): Promise<void> {
    const same = this.session.user()?.id === this.userId;
    this.close(same);
    // A different user: the session service already cleared the caches and ended the old session.
    if (!same) await this.router.navigateByUrl(HOME_URL);
  }

  private endSession(note: SignInNote | null): void {
    this.close(false);
    this.session.endLocally();
    this.session.dropPendingSignIn(note);
    void this.router.navigateByUrl('/login');
  }

  private close(again: boolean): void {
    this.emailState.set(null);
    this.userId = null;
    this.waiting = null;
    this.finish(again);
  }
}
