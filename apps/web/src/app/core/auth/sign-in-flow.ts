import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { ApiError } from '../api/api-error';
import { HOME_URL, SessionService } from './session.service';

/** Where A00, A02, A03 and A05 lead after the server accepted the password. */
@Injectable({ providedIn: 'root' })
export class SignInFlow {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);

  /** Opens the step that the second factor still needs, otherwise the start page. */
  async next(): Promise<void> {
    const step = this.session.pendingStep();
    // The page that sets up a required factor follows; until then the form shows the general error.
    if (step === 'mfaEnrolmentRequired') throw new ApiError(401, null);
    await this.router.navigateByUrl(step === 'mfaRequired' ? '/login/code' : HOME_URL);
  }
}
