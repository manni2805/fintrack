import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AdminPasswordLink,
  AdminTransferRequest,
  AdminUserInfo,
  AdminUserSummary,
  IdentityProofRequest,
} from '@fintrack/shared';
import { ErrorCode } from '@fintrack/shared/error-code';
import { type Observable, firstValueFrom } from 'rxjs';
import { hasErrorCode } from '../api/api-error';
import { NO_REPLAY } from '../api/skip-relogin';
import { SessionService } from '../auth/session.service';

const USERS = '/api/admin/users';

/**
 * The administration of the instance (ADR 0030, S31, S32, B34, B38). Nothing is kept here or on the
 * device: names, addresses and a password link go straight to the page or sheet that shows them.
 *
 * - A `403 FORBIDDEN` means that the role has gone to somebody else, or that it was the own account:
 *   the session is read again before the caller gets the error, so the menu and the page show what
 *   is true.
 * - No change is ever sent again by itself. After D02 it fails with the `401` while the same user is
 *   signed in again (`NO_REPLAY`), and the administrator decides again.
 */
@Injectable({ providedIn: 'root' })
export class AdminService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);

  /** S31: every account of the instance. */
  users(): Promise<AdminUserSummary[]> {
    return this.ask(this.http.get<AdminUserSummary[]>(USERS));
  }

  /** S32. */
  user(id: string): Promise<AdminUserInfo> {
    return this.ask(this.http.get<AdminUserInfo>(`${USERS}/${encodeURIComponent(id)}`));
  }

  deactivate(id: string): Promise<void> {
    return this.change(id, 'deactivate');
  }

  activate(id: string): Promise<void> {
    return this.change(id, 'activate');
  }

  /** Ends every session of the person. */
  signOut(id: string): Promise<void> {
    return this.change(id, 'sign-out');
  }

  /** B34: the only answer that ever has this link. */
  createPasswordLink(id: string, proof: IdentityProofRequest): Promise<AdminPasswordLink> {
    return this.change<AdminPasswordLink>(id, 'password-reset-link', proof);
  }

  /** B34: removes authenticator and recovery codes. */
  resetSecondFactor(id: string, proof: IdentityProofRequest): Promise<void> {
    return this.change(id, 'mfa-reset', proof);
  }

  /** B34: deletes the account for good. */
  delete(id: string, proof: IdentityProofRequest): Promise<void> {
    return this.change(id, 'deletion', proof);
  }

  /** B38: the answer brings a new session, which `AdminTransfer` takes over. */
  transfer(request: AdminTransferRequest): Promise<void> {
    return this.post('/api/admin/transfer', request);
  }

  private change<T = void>(id: string, action: string, body: object | null = null): Promise<T> {
    return this.post<T>(`${USERS}/${encodeURIComponent(id)}/${action}`, body);
  }

  private post<T>(url: string, body: object | null): Promise<T> {
    const context = new HttpContext().set(NO_REPLAY, true);
    return this.ask(this.http.post<T>(url, body, { context }));
  }

  private async ask<T>(request: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(request);
    } catch (error) {
      // If that fails, the session says what it said before, and the error is shown.
      if (hasErrorCode(error, ErrorCode.FORBIDDEN)) {
        await this.session.refresh().catch(() => undefined);
      }
      throw error;
    }
  }
}
