import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { PendingInvitation } from './pending-invitation';
import { HOME_URL, type PendingStep, SessionService } from './session.service';

const STEP_URL: Record<PendingStep, string> = {
  mfaRequired: '/login/code',
  mfaEnrolmentRequired: '/login/two-factor',
};

/** Where A00, A02, A03 and A05 lead after the server accepted the password, and then A06 and A07. */
@Injectable({ providedIn: 'root' })
export class SignInFlow {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly invitation = inject(PendingInvitation);
  /** This tab has created the first account, and nobody has seen A08 yet. In memory only. */
  private setUp = false;

  /** A00 has created the account: A08 comes before anything else, once the administrator is signed in. */
  setupCompleted(): void {
    this.setUp = true;
  }

  /** Whether A08 may open now. */
  get administratorIsNew(): boolean {
    return this.setUp && this.session.user()?.isInstanceAdmin === true;
  }

  /** A08 is there: it comes only once. */
  administratorKnows(): void {
    this.setUp = false;
  }

  /**
   * Opens the step that the second factor still needs (ADR 0024), then A08 after the setup, then the
   * invitation that the user came from, otherwise the start page.
   */
  async next(): Promise<void> {
    const step = this.session.pendingStep();
    const target = this.invitation.waits() ? '/invitation' : HOME_URL;
    const next = this.administratorIsNew ? '/setup/done' : target;
    await this.router.navigateByUrl(step === null ? next : STEP_URL[step]);
  }

  /** Back on A02 and A03: the invitation that the user came from, otherwise A01. */
  back(): void {
    void this.router.navigateByUrl(this.invitation.waits() ? '/invitation' : '/welcome');
  }
}
