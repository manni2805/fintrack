import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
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

  /** Opens the step that the second factor still needs (ADR 0024), otherwise the start page. */
  async next(): Promise<void> {
    const step = this.session.pendingStep();
    await this.router.navigateByUrl(step === null ? HOME_URL : STEP_URL[step]);
  }
}
