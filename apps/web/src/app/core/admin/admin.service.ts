import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AdminLogGroup,
  AdminLogPage,
  AdminPasswordLink,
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
const LOG = '/api/admin/audit-events';

/** Which events of the log to read. */
export interface AdminLogQuery {
  group?: AdminLogGroup | null;
  /** Who did it, or whom it is about. */
  userId?: string | null;
  cursor?: string | null;
}

/**
 * The administration of the instance (ADR 0030, S31, S32, S35, B34). Nothing is kept here or on the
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

  /** S35: the newest events, or those after a `cursor` of the API; what is `null` filters nothing. */
  log({ group, userId, cursor }: AdminLogQuery = {}): Promise<AdminLogPage> {
    const params = {
      ...(group && { group }),
      ...(userId && { userId }),
      ...(cursor && { cursor }),
    };
    return this.ask(this.http.get<AdminLogPage>(LOG, { params }));
  }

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

  private change<T = void>(id: string, action: string, body: object | null = null): Promise<T> {
    const context = new HttpContext().set(NO_REPLAY, true);
    const url = `${USERS}/${encodeURIComponent(id)}/${action}`;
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
