import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  MfaCodeRequest,
  MfaEnrolmentRequest,
  MfaEnrolmentResponse,
  MfaProofRequest,
  MfaRecoveryCodesResponse,
  MfaSignInEnrolledResponse,
  MfaStatusResponse,
} from '@fintrack/shared';
import { firstValueFrom } from 'rxjs';
import { CsrfService } from '../api/csrf.service';
import { SKIP_RELOGIN } from '../api/skip-relogin';
import { SessionService } from './session.service';

/**
 * The second factor (ADR 0024): set up, look after and turn off in the profile (`/api/me/mfa`), and
 * set up during a sign-in that requires one (`/api/auth/mfa/enrolment`). The code of a normal
 * sign-in is `SessionService.verifyCode()`.
 *
 * Nothing is kept here: secret, codes and recovery codes go straight to the step that shows them.
 * Both confirm calls replace the session, so the CSRF token is forgotten and the next request
 * fetches a new one. It is not fetched here: if that failed, the recovery codes, which the server
 * shows only once, would be lost.
 */
@Injectable({ providedIn: 'root' })
export class MfaService {
  private readonly http = inject(HttpClient);
  private readonly csrf = inject(CsrfService);
  private readonly session = inject(SessionService);

  /** S15 and B30: on or off, since when, how many recovery codes are left. */
  status(): Promise<MfaStatusResponse> {
    return firstValueFrom(this.http.get<MfaStatusResponse>('/api/me/mfa'));
  }

  /** B29: a new key after the current password. It counts only after its first code. */
  startEnrolment(currentPassword: string): Promise<MfaEnrolmentResponse> {
    const body: MfaEnrolmentRequest = { currentPassword };
    return this.post<MfaEnrolmentResponse>('/api/me/mfa/enrolment', body);
  }

  /** B29: the first code turns it on and returns the recovery codes. */
  async confirmEnrolment(code: string): Promise<string[]> {
    const body: MfaCodeRequest = { code };
    const url = '/api/me/mfa/enrolment/confirm';
    const { recoveryCodes } = await this.post<MfaRecoveryCodesResponse>(url, body);
    this.csrf.invalidate();
    return recoveryCodes;
  }

  /** B30: ten new recovery codes; the old ones no longer work. */
  async newRecoveryCodes(proof: MfaProofRequest): Promise<string[]> {
    const url = '/api/me/mfa/recovery-codes';
    return (await this.post<MfaRecoveryCodesResponse>(url, proof)).recoveryCodes;
  }

  /** B30: a key for another authenticator; the old one works until its first code. */
  startReplacement(proof: MfaProofRequest): Promise<MfaEnrolmentResponse> {
    return this.post<MfaEnrolmentResponse>('/api/me/mfa/replacement', proof);
  }

  /** B30: the first code of the new authenticator. */
  async confirmReplacement(code: string): Promise<void> {
    const body: MfaCodeRequest = { code };
    await this.post<null>('/api/me/mfa/replacement/confirm', body);
    this.csrf.invalidate();
  }

  /** B30: removes authenticator and recovery codes (403 while the policy is `required`). */
  async turnOff(proof: MfaProofRequest): Promise<void> {
    await this.post<null>('/api/me/mfa/turn-off', proof);
  }

  /** A07: a key in the middle of a sign-in; the password was entered a moment ago. */
  startRequiredEnrolment(): Promise<MfaEnrolmentResponse> {
    return this.pending<MfaEnrolmentResponse>('/api/auth/mfa/enrolment', null);
  }

  /**
   * A07: the first code finishes the sign-in on the server and returns the recovery codes. The page
   * shows them first and then calls `SessionService.completeSignIn()`.
   */
  async confirmRequiredEnrolment(code: string): Promise<string[]> {
    const body: MfaCodeRequest = { code };
    const url = '/api/auth/mfa/enrolment/confirm';
    const { recoveryCodes } = await this.pending<MfaSignInEnrolledResponse>(url, body);
    this.csrf.invalidate();
    return recoveryCodes;
  }

  private post<T>(url: string, body: object): Promise<T> {
    return firstValueFrom(this.http.post<T>(url, body));
  }

  /** A request of a pending sign-in: nobody is signed in, so D02 must not open. */
  private async pending<T>(url: string, body: object | null): Promise<T> {
    const context = new HttpContext().set(SKIP_RELOGIN, true);
    try {
      return await firstValueFrom(this.http.post<T>(url, body, { context }));
    } catch (error) {
      throw this.session.pendingFailed(error);
    }
  }
}
