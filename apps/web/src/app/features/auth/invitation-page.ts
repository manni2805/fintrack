import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  ErrorCode,
  type InvitationPreviewRequest,
  type InvitationPreviewResponse,
} from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnCard } from '@manni2805/pane/card';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnToast } from '@manni2805/pane/toast';
import { firstValueFrom } from 'rxjs';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { HouseholdsService } from '../../core/households/households.service';
import { HouseholdActions } from '../household/household-actions';
import { FormatService } from '../../core/format/format.service';
import { ApiError } from '../../core/api/api-error';
import { type Message, errorMessage } from '../../core/api/error-message';
import { type AccountInput, HOME_URL, SessionService } from '../../core/auth/session.service';
import { PendingInvitation } from '../../core/auth/pending-invitation';
import { SignInFlow } from '../../core/auth/sign-in-flow';
import { Connectivity } from '../../core/network/connectivity';
import { AccountForm } from './account-form';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { takeFragmentToken } from './fragment-token';
import { NoSignUp } from './no-sign-up';

type State =
  | { kind: 'loading' }
  | { kind: 'invalid' }
  | { kind: 'failed'; message: Message }
  | { kind: 'preview'; preview: InvitationPreviewResponse };

/**
 * A05 · Accept an invitation from `/invitation#token=…`. The token is taken from the fragment
 * (removed from the address at once) and sent to the API in request bodies only. The preview card
 * names an app invitation or who invites into which household with which permission. Signed out,
 * the sign-up form of A02 with the token if sign-up is allowed; if not, an invitation to FinTrack gives
 * way to “No new accounts”, and one to a household offers "Sign in". The token of a
 * household invitation then waits in memory (`PendingInvitation`), and the sign-in, with a second
 * factor too, leads back here; after a reload the link has to be opened again. Signed in, a household
 * invitation offers "Join household" and "Not now"; `409 ALREADY_MEMBER` offers "Open household",
 * `403 INVITATION_EMAIL_MISMATCH` "Sign out", and a used or revoked invitation is shown as invalid.
 */
@Component({
  selector: 'ft-invitation-page',
  imports: [
    AccountForm,
    NoSignUp,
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
      @let current = shown();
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
          @if (signedIn()) {
            <button pnButton variant="filled" size="lg" block (click)="home()">
              {{ t('auth.invitation.openApp') }}
            </button>
          } @else {
            <button pnButton variant="filled" size="lg" block (click)="signIn()">
              {{ t('auth.signIn') }}
            </button>
          }
        }
        @case ('noSignUp') {
          <ft-no-sign-up (signIn)="signIn()" />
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
            @let household = current.preview.household;
            <pn-card class="ft-invitation-card">
              @if (household) {
                <p class="t-headline">
                  {{
                    household.inviterName
                      ? t('auth.invitation.household', {
                          inviter: household.inviterName,
                          name: household.name,
                        })
                      : t('auth.invitation.householdNoInviter', { name: household.name })
                  }}
                </p>
                <p class="t-footnote ft-muted">
                  {{ t(household.canEdit ? 'household.canEdit' : 'household.viewOnly') }}
                </p>
              } @else {
                <p class="t-headline">{{ t('auth.invitation.app') }}</p>
              }
              <p class="t-footnote ft-muted">
                {{
                  t('auth.invitation.validUntil', { date: format.date(current.preview.expiresAt) })
                }}
              </p>
            </pn-card>
            @if (household && signedIn()) {
              @if (joinError(); as message) {
                <pn-banner tone="danger">{{ t(message.key, message.params) }}</pn-banner>
              }
              @switch (outcome()) {
                @case ('member') {
                  <p class="t-body">
                    {{ t('auth.invitation.alreadyMember', { name: household.name }) }}
                  </p>
                  <button
                    pnButton
                    variant="filled"
                    size="lg"
                    block
                    (click)="openHousehold(household.name)"
                  >
                    {{ t('auth.invitation.openHousehold') }}
                  </button>
                }
                @case ('mismatch') {
                  <p class="t-body">{{ t('errors.code.INVITATION_EMAIL_MISMATCH') }}</p>
                  <button pnButton variant="plain" size="lg" block (click)="signOut()">
                    {{ t('auth.signOut') }}
                  </button>
                }
                @default {
                  <button
                    pnButton
                    variant="filled"
                    size="lg"
                    block
                    [loading]="showJoining()"
                    [disabled]="joining() || !online()"
                    (click)="join(household.name)"
                  >
                    {{ t('auth.invitation.join') }}
                  </button>
                  <button pnButton variant="plain" size="lg" block (click)="home()">
                    {{ t('auth.invitation.notNow') }}
                  </button>
                }
              }
            } @else if (signedIn()) {
              <p class="t-body">{{ t('auth.invitation.signedIn') }}</p>
              <button pnButton variant="filled" size="lg" block (click)="home()">
                {{ t('auth.invitation.openApp') }}
              </button>
            } @else if (current.preview.signupAllowed) {
              <ft-account-form [submitLabel]="t('auth.createAccount')" [submit]="signUp" />
              @if (household) {
                <button pnButton variant="plain" size="lg" block (click)="signIn()">
                  {{ t('auth.invitation.haveAccount') }}
                </button>
                <p class="t-footnote ft-muted">{{ t('auth.invitation.comeBack') }}</p>
              }
            } @else {
              <p class="t-body">
                {{ t('auth.invitation.signInToAccept') }} {{ t('auth.invitation.comeBack') }}
              </p>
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
  private readonly flow = inject(SignInFlow);
  private readonly households = inject(HouseholdsService);
  private readonly actions = inject(HouseholdActions);
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  private readonly pending = inject(PendingInvitation);
  /** From the link, or after signing in from `PendingInvitation`. */
  private readonly token = this.takeToken();

  protected readonly state = signal<State>(this.token ? { kind: 'loading' } : { kind: 'invalid' });
  protected readonly skeleton = delayedLoading(computed(() => this.state().kind === 'loading'));
  protected readonly signedIn = computed(() => this.session.user() !== null);
  /** An invitation to FinTrack that gives nobody an account now: the page says only that. */
  protected readonly shown = computed<State | { kind: 'noSignUp' }>(() => {
    const state = this.state();
    if (state.kind !== 'preview' || this.signedIn()) return state;
    const { household, signupAllowed } = state.preview;
    return household || signupAllowed ? state : { kind: 'noSignUp' };
  });
  /** What joining a household found out; `null` before or while joining. */
  protected readonly outcome = signal<'member' | 'mismatch' | null>(null);
  protected readonly joining = signal(false);
  protected readonly showJoining = delayedLoading(this.joining, LOADING_DELAY.button);
  protected readonly joinError = signal<Message | null>(null);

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
    await this.flow.next();
  };

  /** Joins the household (it becomes the active one), then the start page with a toast. */
  protected async join(name: string): Promise<void> {
    if (!this.token || this.joining() || !this.online()) return;
    this.joining.set(true);
    this.joinError.set(null);
    try {
      await this.households.accept(this.token);
      this.toast.show(this.transloco.translate('auth.invitation.joined', { name }), {
        tone: 'success',
      });
      this.home();
    } catch (error) {
      const code = error instanceof ApiError ? error.code : null;
      if (code === ErrorCode.ALREADY_MEMBER) this.outcome.set('member');
      else if (code === ErrorCode.INVITATION_EMAIL_MISMATCH) this.outcome.set('mismatch');
      else if (code === ErrorCode.INVITATION_INVALID) this.state.set({ kind: 'invalid' });
      else this.joinError.set(errorMessage(error));
    } finally {
      this.joining.set(false);
    }
  }

  /**
   * Already a member: the answer names no household id, so the household is found by its name;
   * with two shared households of that name S13 opens the active one.
   */
  protected async openHousehold(name: string): Promise<void> {
    const matches = this.households
      .households()
      .filter((household) => !household.isPrivate && household.name === name);
    const match = matches.length === 1 ? matches[0] : undefined;
    if (match && match.id !== this.households.activeId()) await this.actions.switchTo(match.id);
    void this.router.navigateByUrl('/household');
  }

  /** The invitation is for another address: sign out; the page then offers the signed-out way. */
  protected async signOut(): Promise<void> {
    try {
      await this.session.signOut();
      this.outcome.set(null);
    } catch (error) {
      this.joinError.set(errorMessage(error));
    }
  }

  protected home(): void {
    void this.router.navigateByUrl(HOME_URL);
  }

  protected signIn(): void {
    const state = this.state();
    const forHousehold = state.kind === 'preview' && state.preview.kind === 'household';
    if (this.token && forHousehold) this.pending.hold(this.token);
    void this.router.navigateByUrl('/login');
  }

  private takeToken(): string | null {
    const waiting = this.pending.take();
    return takeFragmentToken() ?? waiting;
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
