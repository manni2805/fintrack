import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { LanguageSwitch } from '../../building-blocks/language-switch/language-switch';
import { ApiError } from '../../core/api/api-error';
import { type AccountInput, SessionService } from '../../core/auth/session.service';
import { SignInFlow } from '../../core/auth/sign-in-flow';
import { Connectivity } from '../../core/network/connectivity';
import { AccountForm } from './account-form';

/**
 * A00 · Instance setup: creates the instance admin while no user exists (ADR 0010). If someone
 * else finished the setup first, the API answers `409 SETUP_ALREADY_COMPLETED` and the page leads
 * to sign-in.
 */
@Component({
  selector: 'ft-setup-page',
  imports: [AccountForm, LanguageSwitch, PnBanner, PnButton, PnEmptyState, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="ft-auth" *transloco="let t">
      <p class="ft-auth-brand t-headline">{{ t('app.name') }}</p>
      <h1 class="t-large-title">{{ t('auth.setup.title') }}</h1>
      @if (alreadySetUp()) {
        <pn-empty-state icon="check-circle" [title]="t('errors.code.SETUP_ALREADY_COMPLETED')">
          {{ t('auth.setup.doneBody') }}
          <button pnButton pnAction variant="filled" (click)="signIn()">
            {{ t('auth.signIn') }}
          </button>
        </pn-empty-state>
      } @else {
        @if (!online()) {
          <pn-banner tone="warning">{{ t('auth.setup.offline') }}</pn-banner>
        }
        <p class="t-body">{{ t('auth.setup.intro') }}</p>
        <pn-banner tone="warning">{{ t('auth.setup.warning') }}</pn-banner>
        <p class="t-footnote ft-muted">{{ t('auth.setup.mode.' + mode()) }}</p>
        <ft-account-form
          [submitLabel]="t('auth.setup.submit')"
          [submit]="createAdmin"
          [blockOffline]="true"
        />
      }
      <footer class="ft-auth-footer"><ft-language-switch /></footer>
    </main>
  `,
})
export class SetupPage {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly flow = inject(SignInFlow);
  protected readonly online = inject(Connectivity).online;
  protected readonly alreadySetUp = signal(false);
  protected readonly mode = computed(() => this.session.config()?.registrationMode ?? 'invite');

  protected readonly createAdmin = async (input: AccountInput): Promise<void> => {
    try {
      await this.session.setUp(input, () => this.flow.setupCompleted());
    } catch (error) {
      if (error instanceof ApiError && error.code === ErrorCode.SETUP_ALREADY_COMPLETED) {
        this.alreadySetUp.set(true);
        return;
      }
      throw error;
    }
    await this.flow.next();
  };

  protected signIn(): void {
    this.session.markSetUp();
    void this.router.navigateByUrl('/login');
  }
}
