import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { LanguageSwitch } from '../../building-blocks/language-switch/language-switch';
import { SessionService } from '../../core/auth/session.service';
import { Connectivity } from '../../core/network/connectivity';

/**
 * A01 · Welcome: the entry without a session. "Create account" only in registration mode `open`;
 * in `invite` and `closed` mode the page says what that means. It says nothing about invitations to a
 * household, which may still be a way in: strangers must not learn that (ADR 0010).
 */
@Component({
  selector: 'ft-welcome-page',
  imports: [LanguageSwitch, PnBanner, PnButton, PnList, PnListRow, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="ft-auth" *transloco="let t">
      @if (!online()) {
        <pn-banner tone="warning">{{ t('auth.offline') }}</pn-banner>
      }
      <h1 class="t-large-title">{{ t('app.name') }}</h1>
      <p class="t-body">{{ t('auth.welcome.tagline') }}</p>
      <pn-list>
        <pn-list-row icon="target" [title]="t('auth.welcome.benefitGoals')" />
        <pn-list-row icon="refresh" [title]="t('auth.welcome.benefitRates')" />
        <pn-list-row icon="check-circle" [title]="t('auth.welcome.benefitExemption')" />
      </pn-list>
      <div class="ft-auth-actions">
        @if (mode() === 'open') {
          <button pnButton variant="filled" size="lg" block (click)="go('/register')">
            {{ t('auth.createAccount') }}
          </button>
          <button pnButton variant="tinted" size="lg" block (click)="go('/login')">
            {{ t('auth.signIn') }}
          </button>
        } @else {
          @if (mode(); as closed) {
            <p class="t-body">{{ t('auth.noSignUp.' + closed) }}</p>
          }
          <button pnButton variant="filled" size="lg" block (click)="go('/login')">
            {{ t('auth.signIn') }}
          </button>
        }
      </div>
      <footer class="ft-auth-footer"><ft-language-switch /></footer>
    </main>
  `,
})
export class WelcomePage {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  protected readonly online = inject(Connectivity).online;
  protected readonly mode = computed(() => this.session.config()?.registrationMode);

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }
}
