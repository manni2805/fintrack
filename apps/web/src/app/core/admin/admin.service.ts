import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import type {
  AdminInvitation,
  AdminInvitationCreateRequest,
  AdminLogGroup,
  AdminLogPage,
  AdminOverview,
  AdminPasswordLink,
  AdminRegistration,
  AdminRegistrationUpdateRequest,
  AdminStatus,
  AdminTransferRequest,
  AdminUserInfo,
  AdminUserSummary,
  CreatedAdminInvitation,
  IdentityProofRequest,
} from '@fintrack/shared';
import { ErrorCode } from '@fintrack/shared/error-code';
import { type Observable, firstValueFrom } from 'rxjs';
import { hasErrorCode } from '../api/api-error';
import { NO_REPLAY } from '../api/skip-relogin';
import { SessionService } from '../auth/session.service';

const USERS = '/api/admin/users';
const REGISTRATION = '/api/admin/registration';
const OVERVIEW = '/api/admin/overview';
const STATUS = '/api/admin/status';
const TEST_MAIL = '/api/admin/test-mail';
const INVITATIONS = '/api/admin/invitations';
const LOG = '/api/admin/audit-events';
const TRANSFER = '/api/admin/transfer';

/** Which events of the log to read. */
export interface AdminLogQuery {
  group?: AdminLogGroup | null;
  /** Who did it, or whom it is about. */
  userId?: string | null;
  cursor?: string | null;
}

/** For a change: after D02 the administrator decides again. */
const once = () => ({ context: new HttpContext().set(NO_REPLAY, true) });

/**
 * The administration of the instance (ADR 0030, S30–S35, B34–B36, B38). Nothing is kept here or on the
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
  private readonly sendingState = signal(false);
  /**
   * S34: a test mail is on its way. Known here because the page may be left and opened again
   * meanwhile. It ends with the session, which cancels the request.
   */
  readonly sendingTestMail = this.sendingState.asReadonly();

  /** S30: the numbers and notes of the start page. */
  overview(): Promise<AdminOverview> {
    return this.ask(this.http.get<AdminOverview>(OVERVIEW));
  }

  /** S34: whether FinTrack is set up correctly. */
  status(): Promise<AdminStatus> {
    return this.ask(this.http.get<AdminStatus>(STATUS));
  }

  /** S34: a mail to the own address. The answer waits for the mail server, up to 20 seconds. */
  async sendTestMail(): Promise<void> {
    this.sendingState.set(true);
    try {
      await this.ask(this.http.post<null>(TEST_MAIL, null, once()));
    } finally {
      this.sendingState.set(false);
    }
  }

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

  /** S33: who can create an account. */
  registration(): Promise<AdminRegistration> {
    return this.ask(this.http.get<AdminRegistration>(REGISTRATION));
  }

  updateRegistration(change: AdminRegistrationUpdateRequest): Promise<AdminRegistration> {
    return this.ask(this.http.patch<AdminRegistration>(REGISTRATION, change, once()));
  }

  /** S33: the open invitations to this FinTrack, without their links. */
  invitations(): Promise<AdminInvitation[]> {
    return this.ask(this.http.get<AdminInvitation[]>(INVITATIONS));
  }

  /** B35: its link is only in this answer. */
  createInvitation(invitation: AdminInvitationCreateRequest): Promise<CreatedAdminInvitation> {
    return this.ask(this.http.post<CreatedAdminInvitation>(INVITATIONS, invitation, once()));
  }

  /** B36. */
  async withdrawInvitation(id: string): Promise<void> {
    await this.ask(this.http.delete(`${INVITATIONS}/${encodeURIComponent(id)}`, once()));
  }

  /** B38: the answer brings a new session, which `AdminTransfer` takes over. */
  async transfer(request: AdminTransferRequest): Promise<void> {
    await this.ask(this.http.post(TRANSFER, request, once()));
  }

  private change<T = void>(id: string, action: string, body: object | null = null): Promise<T> {
    const url = `${USERS}/${encodeURIComponent(id)}/${action}`;
    return this.ask(this.http.post<T>(url, body, once()));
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
