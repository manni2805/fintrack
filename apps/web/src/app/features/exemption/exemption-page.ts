import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { HouseholdSwitcher } from '../../building-blocks/household-switcher/household-switcher';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { HOME_URL } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';
import { ExemptionService } from '../../core/exemption/exemption.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { HouseholdActions } from '../household/household-actions';
import { NotificationBell } from '../notifications/notification-bell';
import {
  chooseHolder,
  chooseYear,
  currentTaxYear,
  holderChoices,
  readYear,
  yearChoices,
} from './exemption-choice';

/**
 * S09 · Tax exemption: the exemption orders of a person or a couple in one tax year, in the private
 * household of the user. Whom and which year it shows lives in the address (`holder`, `year`); what
 * does not exist there falls back to the user and the current year. Looking at somebody without a year
 * creates nothing.
 */
@Component({
  selector: 'ft-exemption-page',
  imports: [
    HouseholdSwitcher,
    LoadProblem,
    NotificationBell,
    PageHeader,
    PnBanner,
    PnIconGroup,
    PnSkeleton,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header large [title]="t('nav.exemption')">
        @if (holder(); as shown) {
          <p pnSubtitle class="ft-exemption-sub">
            <span
              >{{ t('exemption.allowance', { year: taxYear() }) }} ·
              {{ t('exemption.mode.' + shown.assessment) }}</span
            >
            <span class="ft-exemption-names ft-long-name">{{ names(shown) }}</span>
          </p>
        }
        <ft-household-switcher
          pnSubtitle
          [households]="households.households()"
          [activeId]="households.activeId() ?? ''"
          [offline]="!online()"
          (opened)="actions.loadList()"
          (choose)="actions.switchTo($event)"
          (create)="actions.create()"
        />
        <pn-icon-group pnTrailing [label]="t('nav.exemption')">
          <ft-notification-bell />
        </pn-icon-group>
      </ft-page-header>
      <div class="ft-page">
        @if (choices()) {
          @if (!online()) {
            <pn-banner tone="warning" [title]="t('offline.title')">
              {{ t('offline.sheetHint') }}
            </pn-banner>
          } @else if (exemption.error(); as error) {
            <ft-load-problem [error]="error" (retry)="load()" />
          }
        } @else if (exemption.error(); as error) {
          <ft-load-problem [error]="error" (retry)="load()" (back)="go(homeUrl)" />
        } @else {
          <div [attr.aria-busy]="true">
            @if (skeleton()) {
              <pn-skeleton variant="block" height="160" />
            }
          </div>
        }
      </div>
    </ng-container>
  `,
})
export class ExemptionPage {
  protected readonly exemption = inject(ExemptionService);
  protected readonly households = inject(HouseholdsService);
  protected readonly actions = inject(HouseholdActions);
  protected readonly online = inject(Connectivity).online;
  private readonly now = inject(CLOCK);
  private readonly router = inject(Router);
  private readonly query = toSignal(inject(ActivatedRoute).queryParamMap, { requireSync: true });

  protected readonly homeUrl = HOME_URL;

  /** Whom the page can show; `null` until the persons and the years are known. */
  protected readonly choices = computed(() => {
    const persons = this.exemption.persons();
    const years = this.exemption.years();
    return persons && years ? holderChoices(persons, years) : null;
  });
  protected readonly holder = computed(() => {
    const query = this.query();
    const year = readYear(query.get('year')) ?? currentTaxYear(this.now());
    return chooseHolder(this.choices() ?? [], query.get('holder'), year);
  });
  private readonly years = computed(() =>
    yearChoices(this.holder(), this.exemption.years() ?? [], this.now()),
  );
  protected readonly taxYear = computed(() =>
    chooseYear(this.years(), this.query().get('year'), this.now()),
  );
  protected readonly skeleton = delayedLoading(
    computed(() => this.choices() === null && this.exemption.error() === null),
  );

  constructor() {
    effect(() => {
      if (this.households.activeId() && this.exemption.available()) untracked(() => this.load());
    });
  }

  protected load(): void {
    void this.exemption.load();
  }

  /** “Alex”, or “Alex & Sam”. */
  protected names({ persons }: { persons: { name: string }[] }): string {
    return persons.map(({ name }) => name).join(' & ');
  }

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }
}
