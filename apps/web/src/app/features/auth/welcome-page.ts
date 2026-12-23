import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnIcon } from '@manni2805/pane/icon';
import { AppMark } from '../../building-blocks/app-mark/app-mark';
import { LanguageSwitch } from '../../building-blocks/language-switch/language-switch';
import { SessionService } from '../../core/auth/session.service';
import { Connectivity } from '../../core/network/connectivity';

const BENEFITS = [
  { name: 'goals', icon: 'target' },
  { name: 'rates', icon: 'repeat' },
  { name: 'exemption', icon: 'percent' },
] as const;

/**
 * A01 · Welcome: the entry without a session. "Create account" only in registration mode `open`;
 * in `invite` and `closed` mode the page says what that means. It says nothing about invitations to a
 * household, which may still be a way in: strangers must not learn that (ADR 0010).
 */
@Component({
  selector: 'ft-welcome-page',
  imports: [AppMark, LanguageSwitch, PnBanner, PnButton, PnIcon, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="ft-auth ft-welcome" *transloco="let t">
      @if (!online()) {
        <pn-banner tone="warning">{{ t('auth.offline') }}</pn-banner>
      }
      <ft-app-mark large />
      <h1 class="t-large-title">{{ t('app.name') }}</h1>
      <p class="t-body ft-muted">{{ t('auth.welcome.tagline') }}</p>
      <ul class="ft-benefits">
        @for (benefit of benefits; track benefit.name) {
          <li>
            <pn-icon class="ft-benefit-icon" [name]="benefit.icon" [size]="20" />
            <div>
              <p class="t-headline">{{ t('auth.welcome.' + benefit.name + '.title') }}</p>
              <p class="t-subhead ft-muted">{{ t('auth.welcome.' + benefit.name + '.text') }}</p>
            </div>
          </li>
        }
      </ul>
      <div class="ft-auth-actions">
        @if (mode() === 'open') {
          <button pnButton variant="filled" size="lg" block (click)="go('/register')">
            {{ t('auth.createAccount') }}
          </button>
          <button pnButton variant="tinted" size="lg" block (click)="go('/login')">
            {{ t('auth.signIn') }}
          </button>
        } @else {
          <button pnButton variant="filled" size="lg" block (click)="go('/login')">
            {{ t('auth.signIn') }}
          </button>
          @if (mode(); as closed) {
            <p class="t-footnote ft-muted">{{ t('auth.noSignUp.' + closed) }}</p>
          }
        }
      </div>
      <footer class="ft-auth-footer"><ft-language-switch /></footer>
    </main>
  `,
})
export class WelcomePage {
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  protected readonly benefits = BENEFITS;
  protected readonly online = inject(Connectivity).online;
  protected readonly mode = computed(() => this.session.config()?.registrationMode);

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }
}
