import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { type PnNavItem, PnAppShell, PnIconButton, PnTooltip } from '@manni2805/pane';
import { filter, map } from 'rxjs';
import { AppMark } from '../../building-blocks/app-mark/app-mark';
import { SessionService } from '../../core/auth/session.service';
import { LanguageService } from '../../i18n/language.service';

/**
 * The signed-in frame (`_foundations.md` → Navigation): `pn-app-shell` with a tab bar below
 * 840 px and the sidebar from there. Only entries whose pages exist are listed; each later slice
 * adds its own (Overview, Savings goals, Accounts, Tax exemption, Household). "More" is phone
 * only, "Settings" desktop only; the profile sits at the bottom of the sidebar.
 */
@Component({
  selector: 'ft-shell',
  imports: [AppMark, PnAppShell, PnIconButton, PnTooltip, RouterOutlet, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pn-app-shell
      [items]="items()"
      [value]="active()"
      (valueChange)="open($event)"
      *transloco="let t"
    >
      <ft-app-mark pnHeader [label]="t('app.name')" />
      <span pnHeader class="t-headline ft-shell-name" aria-hidden="true">{{ t('app.name') }}</span>
      <pn-tooltip pnFooter [label]="t('nav.profile')">
        <button
          pnIconButton
          variant="plain"
          icon="user"
          [label]="t('nav.profile')"
          (click)="open('profile')"
        ></button>
      </pn-tooltip>
      <span pnFooter class="ft-shell-user">{{ name() }}</span>
      <router-outlet />
    </pn-app-shell>
  `,
})
export class Shell {
  private readonly router = inject(Router);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
  private readonly session = inject(SessionService);
  protected readonly name = computed(() => this.session.user()?.name ?? '');

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );

  /** The first path segment: `more`, `settings`, `profile`. */
  protected readonly active = computed(() => this.url().split(/[/?#]/)[1] ?? '');

  protected readonly items = computed<PnNavItem[]>(() => {
    this.language.lang();
    return [
      { value: 'more', label: this.transloco.translate('nav.more'), icon: 'more', desktop: false },
      {
        value: 'settings',
        label: this.transloco.translate('nav.settings'),
        icon: 'settings',
        mobile: false,
      },
    ];
  });

  protected open(value: string | undefined): void {
    if (value) void this.router.navigateByUrl(`/${value}`);
  }
}
