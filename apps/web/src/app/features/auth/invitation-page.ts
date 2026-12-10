import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  ErrorCode,
  type InvitationPreviewRequest,
  type InvitationPreviewResponse,
} from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner, PnButton, PnCard, PnEmptyState, PnSkeleton } from '@manni2805/pane';
import { firstValueFrom } from 'rxjs';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { FormatService } from '../../core/format/format.service';
import { ApiError } from '../../core/api/api-error';
import { type Message, errorMessage } from '../../core/api/error-message';
import { type AccountInput, HOME_URL, SessionService } from '../../core/auth/session.service';
import { Connectivity } from '../../core/network/connectivity';
import { AccountForm } from './account-form';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { takeFragmentToken } from './fragment-token';

type State =
  | { kind: 'loading' }
  | { kind: 'invalid' }
  | { kind: 'failed'; message: Message }
  | { kind: 'preview'; preview: InvitationPreviewResponse };

/**
 * A05 · Accept an invitation from `/invitation#token=…`. The token is taken from the fragment
 * (removed from the address at once) and sent to the API in request bodies only. This slice knows
 * app invitations (registration mode `invite`): the preview card and the sign-up form of A02 with
 * the token. Household invitations (join, "Not now", sign in and come back) come with the
 * households slice.
 */
@Component({
  selector: 'ft-invitation-page',
  imports: [
    AccountForm,
    PageHeader,
    PnBanner,
    PnButton,
    PnCard,
    PnEmptyState,
    PnSkeleton,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="ft-auth" *transloco="let t">
      <ft-page-header [title]="t('auth.invitation.title')" [back]="false" />
      @if (!online()) {
        <pn-banner tone="warning">{{ t('auth.invitation.offline') }}</pn-banner>
      }
      @let current = state();
      @switch (current.kind) {
        @case ('loading') {
          <div class="ft-form" [attr.aria-busy]="true">
            @if (skeleton()) {
              <pn-skeleton variant="block" height="96" />
            }
          </div>
        }
        @case ('invalid') {
          <pn-empty-state icon="mail" [title]="t('auth.invitation.invalidTitle')">
            {{ t('auth.invitation.invalidBody') }}
          </pn-empty-state>
        }
        @case ('failed') {
          @if (current.kind === 'failed') {
            <pn-banner tone="danger" [action]="{ label: t('common.retry'), onClick: retry }">
              {{ t(current.message.key, current.message.params) }}
            </pn-banner>
          }
        }
        @case ('preview') {
          @if (current.kind === 'preview') {
            <pn-card class="ft-invitation-card">
              <p class="t-headline">{{ t('auth.invitation.app') }}</p>
              <p class="t-footnote ft-muted">
                {{
                  t('auth.invitation.validUntil', { date: format.date(current.preview.expiresAt) })
                }}
              </p>
            </pn-card>
            @if (signedIn()) {
              <p class="t-body">{{ t('auth.invitation.signedIn') }}</p>
              <button pnButton variant="filled" size="lg" block (click)="home()">
                {{ t('auth.invitation.openApp') }}
              </button>
            } @else if (current.preview.signupAllowed) {
              <ft-account-form [submitLabel]="t('auth.createAccount')" [submit]="signUp" />
            } @else {
              <p class="t-body">{{ t('auth.invitation.signupClosed') }}</p>
              <button pnButton variant="filled" size="lg" block (click)="signIn()">
                {{ t('auth.signIn') }}
              </button>
            }
          }
        }
      }
    </main>
  `,
})
export class InvitationPage {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  private readonly token = takeFragmentToken();

  protected readonly state = signal<State>(this.token ? { kind: 'loading' } : { kind: 'invalid' });
  protected readonly skeleton = delayedLoading(computed(() => this.state().kind === 'loading'));
  protected readonly signedIn = computed(() => this.session.user() !== null);

  constructor() {
    void this.load();
  }

  protected readonly retry = (): void => {
    this.state.set({ kind: 'loading' });
    void this.load();
  };

  protected readonly signUp = async (input: AccountInput): Promise<void> => {
    if (!this.token) return;
    try {
      await this.session.register({ ...input, invitationToken: this.token });
    } catch (error) {
      if (error instanceof ApiError && error.code === ErrorCode.INVITATION_INVALID) {
        this.state.set({ kind: 'invalid' });
        return;
      }
      throw error;
    }
    await this.router.navigateByUrl(HOME_URL);
  };

  protected home(): void {
    void this.router.navigateByUrl(HOME_URL);
  }

  protected signIn(): void {
    void this.router.navigateByUrl('/login');
  }

  private async load(): Promise<void> {
    if (!this.token) return;
    const body: InvitationPreviewRequest = { token: this.token };
    try {
      const preview = await firstValueFrom(
        this.http.post<InvitationPreviewResponse>('/api/invitations/preview', body),
      );
      this.state.set({ kind: 'preview', preview });
    } catch (error) {
      if (error instanceof ApiError && error.code === ErrorCode.INVITATION_INVALID) {
        this.state.set({ kind: 'invalid' });
      } else {
        this.state.set({ kind: 'failed', message: errorMessage(error) });
      }
    }
  }
}
