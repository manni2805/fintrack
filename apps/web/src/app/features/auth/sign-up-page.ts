import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { type AccountInput, SessionService } from '../../core/auth/session.service';
import { SignInFlow } from '../../core/auth/sign-in-flow';
import { Connectivity } from '../../core/network/connectivity';
import { AccountForm } from './account-form';
import { AuthHeader } from './auth-header';
import { NoSignUp } from './no-sign-up';

/**
 * A02 · Sign up (registration mode `open`; with an invitation see A05). In the other modes the page says
 * that there are no new accounts.
 */
@Component({
  selector: 'ft-sign-up-page',
  imports: [AccountForm, NoSignUp, AuthHeader, PnBanner, PnButton, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="ft-auth" *transloco="let t">
      <ft-auth-header [title]="t('auth.createAccount')" (navigate)="flow.back()">
        @if (open()) {
          <p class="t-body ft-muted">{{ t('auth.signUp.intro') }}</p>
        }
      </ft-auth-header>
      @if (!online()) {
        <pn-banner tone="warning">{{ t('auth.offline') }}</pn-banner>
      }
      @if (open()) {
        <ft-account-form [submitLabel]="t('auth.createAccount')" [submit]="signUp" />
        <button pnButton variant="plain" size="lg" block (click)="go('/login')">
          {{ t('auth.signUp.haveAccount') }}
        </button>
      } @else {
        <ft-no-sign-up (signIn)="go('/login')" />
      }
    </main>
  `,
})
export class SignUpPage {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  protected readonly flow = inject(SignInFlow);
  protected readonly online = inject(Connectivity).online;
  protected readonly open = computed(() => this.session.config()?.registrationMode === 'open');

  protected readonly signUp = async (input: AccountInput): Promise<void> => {
    await this.session.register(input);
    await this.flow.next();
  };

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }
}
