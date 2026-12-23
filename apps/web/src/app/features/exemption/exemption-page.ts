import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { EXEMPTION_SECTIONS, type ExemptionYearInfo, type PersonInfo } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnFieldGroup } from '@manni2805/pane/field-group';
import { PnIconButton } from '@manni2805/pane/icon-button';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { type PnMenuItem, PnMenu, PnMenuTrigger } from '@manni2805/pane/menu';
import { PnSegmented } from '@manni2805/pane/segmented';
import { PnSelect } from '@manni2805/pane/select';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnTooltip } from '@manni2805/pane/tooltip';
import { HouseholdSwitcher } from '../../building-blocks/household-switcher/household-switcher';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { OfflineBanner } from '../../building-blocks/offline-banner/offline-banner';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { HOME_URL } from '../../core/auth/session.service';
import { CLOCK } from '../../core/clock';
import { ExemptionService } from '../../core/exemption/exemption.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { readAgain } from '../../core/network/read-again';
import { readPageViews } from '../../core/page-views/page-views.service';
import { LanguageService } from '../../i18n/language.service';
import { HouseholdActions } from '../household/household-actions';
import { NotificationBell } from '../notifications/notification-bell';
import { NothingSelected } from '../view/nothing-selected';
import { ViewActions } from '../view/view-actions';
import { ExemptionActions } from './exemption-actions';
import {
  type HolderChoice,
  MAX_YEAR_SEGMENTS,
  chooseHolder,
  chooseYear,
  currentTaxYear,
  holderChoices,
  readYear,
  yearChoices,
} from './exemption-choice';
import { ExemptionEmpty } from './exemption-empty';
import { ExemptionLink } from './exemption-link';
import { ExemptionYear } from './exemption-year';
import { leaveWhenHidden } from './leave-when-hidden';
import { NothingShared } from './nothing-shared';
import { SharedBanner } from './shared-banner';
import { usageDays } from './usage-days';

/** The value of the last option of “For”, which opens B32; no id looks like it. */
const ADD_PERSON = 'add-person';

/**
 * S09 · Tax exemption: the exemption orders of a person or a couple in one tax year. Whom and which
 * year it shows lives in the address (`holder`, `year`); what does not exist there falls back to the
 * user and the current year. Looking at somebody without a year creates nothing.
 *
 * In a shared household it shows the holders shared into it, only to look at: `ExemptionService` says
 * whether anything can be changed (`canChange`), and without that no way to a change is there.
 *
 * “View” (B23) chooses the sections of a year with orders, in every household and for every year and
 * holder. Until that choice is known the page shows only its loading state.
 */
@Component({
  selector: 'ft-exemption-page',
  imports: [
    ExemptionEmpty,
    ExemptionYear,
    HouseholdSwitcher,
    LoadProblem,
    NothingSelected,
    NothingShared,
    NotificationBell,
    OfflineBanner,
    PageHeader,
    PnEmptyState,
    PnFieldGroup,
    PnIconButton,
    PnIconGroup,
    PnMenu,
    PnMenuTrigger,
    PnSegmented,
    PnSelect,
    PnSkeleton,
    PnTooltip,
    SharedBanner,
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
          @if (menuItems().length > 0) {
            <pn-tooltip side="start" [label]="t('common.moreActions')">
              <button
                #more
                pnIconButton
                variant="plain"
                icon="more"
                [label]="t('common.moreActions')"
                [pnMenuTrigger]="menu"
              ></button>
              <!-- Only with its trigger: without one Pane shows a menu in place. -->
              <pn-menu #menu [label]="t('nav.exemption')" [items]="menuItems()" />
            </pn-tooltip>
          }
        </pn-icon-group>
      </ft-page-header>
      <div class="ft-page">
        @let view = visible();
        @if (view && choices()) {
          @if (!online()) {
            <ft-offline-banner />
          } @else if (outdated(); as error) {
            <ft-load-problem [error]="error" (retry)="retry()" (back)="go(homeUrl)" />
          }
          @if (holderOptions().length > 1 || yearOptions().length > 1) {
            <div class="ft-exemption-pickers">
              @if (holderOptions().length > 1) {
                <pn-select
                  #holderSelect
                  name="holder"
                  [label]="t('exemption.for')"
                  [options]="holderOptions()"
                  [value]="holder()?.id"
                  (valueChange)="showHolder($event)"
                />
              }
              @if (yearOptions().length > maxSegments) {
                <pn-select
                  name="year"
                  [label]="t('filter.year')"
                  [options]="yearOptions()"
                  [value]="'' + taxYear()"
                  (valueChange)="showYear($event)"
                />
              } @else if (yearOptions().length > 1) {
                <pn-field-group [label]="t('filter.year')">
                  <pn-segmented
                    [label]="t('filter.year')"
                    [options]="yearOptions()"
                    [value]="'' + taxYear()"
                    (valueChange)="showYear($event)"
                  />
                </pn-field-group>
              }
            </div>
          }
          @let shown = holder();
          @if (!shown) {
            <ft-nothing-shared />
          } @else if (!canChange()) {
            <ft-shared-banner [holder]="shown" />
          }
          @if (shown && !current()) {
            @if (!canChange()) {
              <pn-empty-state
                icon="percent"
                [title]="t('empty.exemption.yearTitle', { year: taxYear() })"
              />
            } @else {
              <ft-exemption-empty
                [holder]="shown"
                [taxYear]="taxYear()"
                [before]="before()"
                [previous]="detail()"
                (addOrder)="openOrder(shown)"
              />
            }
          }
          @if (detail(); as year) {
            @if (shown && current() && nothingChosen()) {
              <ft-nothing-selected (choose)="chooseSections()" />
            } @else if (shown && current()) {
              <ft-exemption-year
                [year]="year"
                [visible]="view"
                [readOnly]="!canChange()"
                (addOrder)="openOrder(shown)"
                (openOrder)="link.openOrder($event.id)"
                (openUsages)="link.openUsages(year)"
              />
            }
          } @else if (yearError(); as error) {
            <ft-load-problem [error]="error" (retry)="retry()" (back)="go(homeUrl)" />
          } @else if (yearId()) {
            <div [attr.aria-busy]="true">
              @if (yearSkeleton()) {
                <pn-skeleton variant="block" height="240" />
              }
            </div>
          }
        } @else if (!choices() && exemption.error(); as error) {
          <ft-load-problem [error]="error" (retry)="retry()" (back)="go(homeUrl)" />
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
  private readonly persons = inject(ExemptionActions);
  protected readonly link = inject(ExemptionLink);
  private readonly destroyRef = inject(DestroyRef);
  private readonly focus = inject(PageFocus);
  private readonly now = inject(CLOCK);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
  private readonly views = readPageViews();
  private readonly view = inject(ViewActions);
  private readonly more = viewChild('more', { read: ElementRef<HTMLElement> });
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });

  protected readonly canChange = this.exemption.canChange;
  protected readonly homeUrl = HOME_URL;
  protected readonly maxSegments = MAX_YEAR_SEGMENTS;

  /** Whom the page can show; `null` until the persons and the years are known. */
  protected readonly choices = computed(() => {
    const persons = this.canChange() ? this.exemption.persons() : [];
    const years = this.exemption.years();
    return persons && years ? holderChoices(persons, years) : null;
  });
  protected readonly holder = computed(() => {
    const query = this.query();
    const year = readYear(query.get('year')) ?? currentTaxYear(this.now());
    return chooseHolder(this.choices() ?? [], query.get('holder'), year);
  });
  private readonly years = computed(() => this.yearsOf(this.holder()));
  protected readonly taxYear = computed(() =>
    chooseYear(this.years(), this.query().get('year'), this.now()),
  );
  /** The chosen year if it has orders, and else the year before if that one has. */
  protected readonly current = computed(() => this.withOrders(this.taxYear()));
  protected readonly before = computed(() =>
    this.current() || !this.canChange() ? null : this.withOrders(this.taxYear() - 1),
  );
  /** The year whose orders the page shows; `null` when there are none. */
  protected readonly yearId = computed(() => (this.current() ?? this.before())?.id ?? null);
  protected readonly detail = computed(() => {
    const id = this.yearId();
    return id === null ? null : this.exemption.year(id);
  });
  protected readonly yearError = computed(() => {
    const id = this.yearId();
    return id === null ? null : this.exemption.yearError(id);
  });
  /** Why what the page shows may not be up to date. */
  protected readonly outdated = computed(
    () => this.exemption.error() ?? (this.detail() && this.yearError()),
  );
  protected readonly yearSkeleton = delayedLoading(
    computed(() => this.yearId() !== null && !this.detail() && !this.yearError()),
  );
  protected readonly holderOptions = computed(() => [
    ...(this.choices() ?? []).map((choice) => ({ value: choice.id, label: this.label(choice) })),
    ...(this.canChange()
      ? [{ value: ADD_PERSON, label: this.text('exemption.person.addOption') }]
      : []),
  ]);
  /** Which sections the user switched on (B23); `null` until that is known. */
  protected readonly visible = computed(() => {
    const household = this.households.activeId();
    return household === null ? null : this.views.of(household, 'exemption');
  });
  protected readonly nothingChosen = computed(() => {
    const visible = this.visible();
    return visible !== null && EXEMPTION_SECTIONS.every((section) => !visible[section]);
  });
  /**
   * What can be done with the holder, and “View” (B23), which everybody has as it changes only what
   * they see themselves.
   */
  protected readonly menuItems = computed<PnMenuItem[]>(() => {
    if (!this.choices() || !this.visible()) return [];
    const view: PnMenuItem = {
      label: this.text('view.title'),
      icon: 'eye',
      onSelect: () => void this.chooseSections(),
    };
    return [...this.holderItems(), view];
  });
  private readonly holderItems = computed<PnMenuItem[]>(() => {
    const holder = this.holder();
    if (!holder || !this.canChange()) return [];
    const year = this.current() && this.detail();
    return [
      // The page has the action too, but “View” can hide it together with the orders.
      {
        label: this.text('exemption.orderForm.add'),
        icon: 'plus',
        disabled: !this.online(),
        onSelect: () => this.openOrder(holder),
      },
      ...(year && usageDays(year.taxYear, this.now())
        ? [
            {
              label: this.text('exemption.usageForm.add'),
              icon: 'plus' as const,
              disabled: !this.online(),
              onSelect: () => void this.persons.openUsage({ year }),
            },
          ]
        : []),
      {
        label: this.text('exemption.assessment.title'),
        icon: 'user',
        onSelect: () => void this.openAssessment(holder),
      },
      // A person without a year is no holder yet, and has nothing to show.
      ...(holder.years.length > 0
        ? [
            {
              label: this.text('exemption.shares.title'),
              icon: 'users' as const,
              onSelect: () => void this.persons.openShares(holder),
            },
          ]
        : []),
      ...holder.persons
        // The name of the user is that of their account.
        .filter(({ hasAccount }) => !hasAccount)
        .map((person) => ({
          label: this.text('exemption.person.editNamed', { name: person.name }),
          icon: 'edit' as const,
          onSelect: () => void this.editPerson(person),
        })),
    ];
  });
  private readonly holderSelect = viewChild<PnSelect>('holderSelect');
  protected readonly yearOptions = computed(() =>
    this.years().map((year) => ({ value: `${year}`, label: `${year}` })),
  );
  protected readonly skeleton = delayedLoading(
    computed(() =>
      this.choices() === null ? this.exemption.error() === null : this.visible() === null,
    ),
  );

  constructor() {
    readAgain(() => {
      const id = this.yearId();
      void this.exemption.load();
      if (id !== null) void this.exemption.loadYear(id);
    });
    leaveWhenHidden();
    effect(() => {
      if (this.households.activeId() && this.exemption.available()) {
        untracked(() => void this.exemption.load());
      }
    });
    effect(() => {
      const id = this.yearId();
      if (id !== null) untracked(() => void this.exemption.loadYear(id));
    });
  }

  /**
   * In a shared household only the years shared: a person can have another one with a holder who is
   * not shared, and an empty year would say that there is none.
   */
  private yearsOf(holder: HolderChoice | null): number[] {
    return this.canChange()
      ? yearChoices(holder, this.exemption.years() ?? [], this.now())
      : (holder?.years ?? []).map(({ taxYear }) => taxYear);
  }

  private withOrders(taxYear: number): ExemptionYearInfo | null {
    const year = this.holder()?.years.find((one) => one.taxYear === taxYear);
    return year && year.orderCount > 0 ? year : null;
  }

  protected async retry(): Promise<void> {
    const id = this.yearId();
    await Promise.all([this.exemption.load(), id === null ? null : this.exemption.loadYear(id)]);
    // “Retry” had the focus and is gone.
    this.focus.keep();
  }

  /** “Alex”, or “Alex & Sam”. */
  protected names({ persons }: Pick<HolderChoice, 'persons'>): string {
    return persons.map(({ name }) => name).join(' & ');
  }

  /** The option of “For”. Two members can share persons of the same name: then also who shares them. */
  private label(choice: HolderChoice): string {
    const option = ({ assessment, persons }: HolderChoice) =>
      this.text(`exemption.option.${assessment}`, { name: this.names({ persons }) });
    const own = option(choice);
    if (this.canChange() || this.choices()?.every((o) => o === choice || option(o) !== own)) {
      return own;
    }
    const { sharedByName: name } = choice;
    return this.text(`exemption.option.${name ? 'sharedBy' : 'sharedByYou'}`, {
      option: own,
      name,
    });
  }

  protected showHolder(id: string | undefined): void {
    if (id === ADD_PERSON) return void this.addPerson();
    const holder = this.choices()?.find((choice) => choice.id === id);
    if (!holder || holder.id === this.holder()?.id) return;
    this.show(holder.id, chooseYear(this.yearsOf(holder), `${this.taxYear()}`, this.now()));
  }

  /** “Add person …” is no choice: the select goes back at once to whom the page shows. */
  private async addPerson(): Promise<void> {
    this.holderSelect()?.value.set(this.holder()?.id);
    const person = await this.persons.addPerson();
    if (person && !this.destroyRef.destroyed) this.showHolder(person.id);
  }

  private async editPerson(person: PersonInfo): Promise<void> {
    if ((await this.persons.editPerson(person)) || this.destroyRef.destroyed) return;
    // Without the person the page shows the user.
    this.show(undefined, this.taxYear());
    this.focus.keep();
  }

  /** B23. */
  protected async chooseSections(): Promise<void> {
    const visible = this.visible();
    if (!visible) return;
    await this.view.open(
      {
        page: 'exemption',
        offered: EXEMPTION_SECTIONS,
        visible: EXEMPTION_SECTIONS.filter((section) => visible[section]),
        update: () => this.views.load(),
      },
      this.more,
    );
  }

  /** B12, to add an order. */
  protected openOrder({ persons }: HolderChoice): void {
    void this.persons.openOrder({ persons, taxYear: this.taxYear() });
  }

  /** B15; afterwards the page shows the holder the year has moved to. */
  private async openAssessment({ persons }: HolderChoice): Promise<void> {
    const year = await this.persons.openAssessment({ persons, taxYear: this.taxYear() });
    if (this.destroyRef.destroyed) return;
    if (year) return this.show(year.holder.id, year.taxYear);
    // A refusal may have been about orders that changed elsewhere.
    const id = this.yearId();
    if (id !== null) void this.exemption.loadYear(id);
  }

  protected showYear(year: string | undefined): void {
    this.show(this.holder()?.id, Number(year));
  }

  /** The choice is no step of the history: Back leaves the page. */
  private show(holder: string | undefined, year: number): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { year, holder },
      replaceUrl: true,
    });
  }

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }

  private text(key: string, params: Record<string, unknown> = {}): string {
    this.language.lang();
    return this.transloco.translate(key, params);
  }
}
