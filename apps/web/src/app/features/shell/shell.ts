import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnAppShell } from '@manni2805/pane/app-shell';
import { PnIconButton } from '@manni2805/pane/icon-button';
import { type PnNavItem, type PnNavSection } from '@manni2805/pane/sidebar';
import { PnTooltip } from '@manni2805/pane/tooltip';
import { filter, map } from 'rxjs';
import { AppMark } from '../../building-blocks/app-mark/app-mark';
import { HouseholdSwitcher } from '../../building-blocks/household-switcher/household-switcher';
import { AccountsService } from '../../core/accounts/accounts.service';
import { SessionService } from '../../core/auth/session.service';
import { GoalsService } from '../../core/goals/goals.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { PushDevice } from '../../core/push/push-device';
import { readAgain } from '../../core/network/read-again';
import { SHOWS_UPDATES } from '../../core/update/app-update';
import { HouseholdActions } from '../household/household-actions';
import { InstallOffer } from '../install/install-offer';
import { LanguageService } from '../../i18n/language.service';

/** The value of the start page `/` (S01) in the navigation. */
const OVERVIEW = 'overview';

/**
 * The signed-in frame (`_foundations.md` → Navigation): `pn-app-shell` with a tab bar below
 * 840 px and the sidebar from there. Only entries whose pages exist are listed. "Overview" comes first
 * for every member; "Savings goals" and "Accounts" are missing for a member who cannot see them; the
 * badge of the accounts counts those with “Check balance”. "Tax exemption" is there in the private
 * household, and in a shared one while its switch is on, also when nothing is shared into it. "More" is phone only,
 * "Household", "Administration" (S30, only for the administrator of the instance) and "Settings"
 * desktop only, in the groups "Manage" and "App"; the profile sits at the bottom of the sidebar. From 1200 px the household switcher (B17) follows the app name in
 * the sidebar head; the narrow rail shows only the app mark. On the overview it offers to install
 * the app (B28).
 */
@Component({
  selector: 'ft-shell',
  imports: [
    AppMark,
    HouseholdSwitcher,
    PnAppShell,
    PnIconButton,
    PnTooltip,
    RouterOutlet,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: SHOWS_UPDATES, useValue: true }],
  template: `
    <pn-app-shell
      [items]="[]"
      [sections]="sections()"
      [value]="marked()"
      (valueChange)="marked.set($event); open($event)"
      *transloco="let t"
    >
      <ft-app-mark pnHeader [label]="t('app.name')" />
      <span pnHeader class="t-headline ft-shell-name" aria-hidden="true">{{ t('app.name') }}</span>
      <ft-household-switcher
        pnHeader
        placement="sidebar"
        [households]="households.households()"
        [activeId]="households.activeId() ?? ''"
        [offline]="!online()"
        (opened)="actions.loadList()"
        (choose)="actions.switchTo($event)"
        (create)="actions.create()"
      />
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
  private readonly accounts = inject(AccountsService);
  private readonly goals = inject(GoalsService);
  protected readonly households = inject(HouseholdsService);
  protected readonly actions = inject(HouseholdActions);
  protected readonly online = inject(Connectivity).online;
  protected readonly name = computed(() => this.session.user()?.name ?? '');

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );

  /**
   * The first path segment: `more`, `settings`, `profile`; the start page `/` is `overview`. All
   * transactions (S08) are a sub-page of the accounts; one of them (S05) belongs to its savings goal
   * and has the tab of the goals.
   */
  protected readonly active = computed(() => {
    const [, segment = '', id] = (this.url().split(/[?#]/)[0] ?? '').split('/');
    if (segment === '') return OVERVIEW;
    if (segment !== 'transactions') return segment;
    return id ? 'goals' : 'accounts';
  });

  /** The entry that is marked. Pane marks the one that was used at once, also if its page does not open. */
  protected readonly marked = linkedSignal<string | undefined>(() => this.active());

  /** Overview, the areas of the household, then "Manage" (Household, Administration) and "App" (Settings); More is phone only. */
  protected readonly sections = computed<PnNavSection[]>(() => {
    this.language.lang();
    const t = (key: string) => this.transloco.translate(key);
    // The tab bar has no room for “Savings goals” on a small phone, so its entry has a short name.
    const goals: PnNavItem[] = [
      { value: 'goals', label: t('nav.goalsTab'), icon: 'target', desktop: false },
      { value: 'goals', label: t('nav.goals'), icon: 'target', mobile: false },
    ];
    const accounts: PnNavItem = {
      value: 'accounts',
      label: t('nav.accounts'),
      icon: 'wallet',
      badge: this.accounts.toCheck() || undefined,
    };
    const exemption: PnNavItem = { value: 'exemption', label: t('nav.exemption'), icon: 'percent' };
    const household: PnNavItem = {
      value: 'household',
      label: t('nav.household'),
      icon: 'users',
      mobile: false,
    };
    const admin: PnNavItem = {
      value: 'admin',
      label: t('admin.title'),
      icon: 'sliders',
      mobile: false,
    };
    const overview: PnNavItem = { value: OVERVIEW, label: t('nav.overview'), icon: 'home' };
    const areas = [
      overview,
      ...(this.goals.visible() ? goals : []),
      ...(this.accounts.visible() ? [accounts] : []),
      ...(this.households.can('exemption.read') ? [exemption] : []),
    ];
    return [
      { items: areas },
      {
        title: t('more.manage'),
        items: this.session.user()?.isInstanceAdmin ? [household, admin] : [household],
      },
      {
        title: t('more.app'),
        items: [
          { value: 'more', label: t('nav.more'), icon: 'menu', desktop: false },
          { value: 'settings', label: t('nav.settings'), icon: 'settings', mobile: false },
        ],
      },
    ];
  });

  constructor() {
    // Registers this device for Web Push again whenever a session begins.
    inject(PushDevice);
    inject(InstallOffer).watch(computed(() => this.active() === OVERVIEW));
    readAgain(() => {
      if (this.accounts.allowed()) void this.accounts.load();
    });
    effect(() => {
      // Again when the user gets the right to see them.
      if (this.households.activeId() && this.accounts.allowed()) {
        untracked(() => void this.accounts.load());
      }
    });
  }

  protected open(value: string | undefined): void {
    if (!value) return;
    const url = value === OVERVIEW ? '/' : `/${value}`;
    // A page that asks before it is left may stay. Its entry is marked again then, and the other one
    // can be used once more; not if a further one was used meanwhile.
    void this.router.navigateByUrl(url).finally(() => {
      if (this.marked() === value) this.marked.set(this.active());
    });
  }
}
