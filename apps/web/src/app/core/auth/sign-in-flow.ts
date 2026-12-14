import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { ApiError } from '../api/api-error';
import { HOME_URL, SessionService } from './session.service';

/** Where A00, A02, A03 and A05 lead after the server accepted the password. */
@Injectable({ providedIn: 'root' })
export class SignInFlow {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);

  /** Opens the start page. */
  async next(): Promise<void> {
    // The pages of the second factor follow; until then the form shows the general error.
    if (this.session.pendingStep() !== null) throw new ApiError(401, null);
    await this.router.navigateByUrl(HOME_URL);
  }
}
