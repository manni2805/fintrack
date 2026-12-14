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

  /**
   * Opens the step that the second factor still needs (ADR 0024), then the invitation that the user
   * came from, otherwise the start page.
   */
  async next(): Promise<void> {
    const step = this.session.pendingStep();
    const target = this.invitation.waits() ? '/invitation' : HOME_URL;
    await this.router.navigateByUrl(step === null ? target : STEP_URL[step]);
  }

  /** Back on A02 and A03: the invitation that the user came from, otherwise A01. */
  back(): void {
    void this.router.navigateByUrl(this.invitation.waits() ? '/invitation' : '/welcome');
  }
}
