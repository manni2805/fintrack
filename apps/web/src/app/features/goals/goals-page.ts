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
import { type GoalInfo, goalProgress } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnButton } from '@manni2805/pane/button';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnIconButton } from '@manni2805/pane/icon-button';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnSegmented } from '@manni2805/pane/segmented';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnTooltip } from '@manni2805/pane/tooltip';
import { GoalCard } from '../../building-blocks/goal/goal-card';
import { HouseholdSwitcher } from '../../building-blocks/household-switcher/household-switcher';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { OfflineBanner } from '../../building-blocks/offline-banner/offline-banner';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { HOME_URL } from '../../core/auth/session.service';
import { FormatService } from '../../core/format/format.service';
import { GoalsService } from '../../core/goals/goals.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { readAgain } from '../../core/network/read-again';
import { LanguageService } from '../../i18n/language.service';
import { HouseholdActions } from '../household/household-actions';
import { NotificationBell } from '../notifications/notification-bell';
import { GoalActions } from './goal-actions';

type Segment = 'active' | 'reached';
/** What S02 hands to S03 in the navigation: its address with the segment, for “Back”. */
export interface GoalsPageState {
  goalsUrl?: string;
}

/**
 * S02 · Savings goals: the goals of the active household, split into active and reached, in the
 * order of the API. The reached ones have an address of their own (`?show=reached`), so a reload and
 * “Back” from S03 return to them. The page reads the list whenever it opens or the household changes; a member
 * who cannot see the goals finds a page that does not exist (404, ADR 0011).
 */
@Component({
  selector: 'ft-goals-page',
  imports: [
    GoalCard,
    HouseholdSwitcher,
    LoadProblem,
    NotificationBell,
    OfflineBanner,
    PageHeader,
    PnButton,
    PnEmptyState,
    PnIconButton,
    PnIconGroup,
    PnSegmented,
    PnSkeleton,
    PnTooltip,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <ft-page-header large [title]="t('nav.goals')">
        <ft-household-switcher
          pnSubtitle
          [households]="households.households()"
          [activeId]="households.activeId() ?? ''"
          [offline]="!online()"
          (opened)="actions.loadList()"
          (choose)="actions.switchTo($event)"
          (create)="actions.create()"
        />
        <pn-icon-group pnTrailing [label]="t('nav.goals')">
          <ft-notification-bell />
          @if (mayAdd()) {
            <pn-tooltip side="start" [label]="t('goal.create')">
              <button
                pnIconButton
                variant="plain"
                icon="plus"
                aria-haspopup="dialog"
                [label]="t('goal.create')"
                (click)="goalActions.add()"
              ></button>
            </pn-tooltip>
          }
        </pn-icon-group>
      </ft-page-header>
      <div class="ft-page">
        @if (goals.list(); as list) {
          @if (!online()) {
            <ft-offline-banner />
          } @else if (goals.error(); as error) {
            <ft-load-problem [error]="error" (retry)="load()" />
          }
          @if (list.length === 0) {
            <pn-empty-state icon="target" [title]="t('empty.goals.title')">
              @if (mayAdd()) {
                {{ t('empty.goals.body') }}
              }
              @if (mayAdd()) {
                <button
                  pnButton
                  pnAction
                  variant="filled"
                  type="button"
                  aria-haspopup="dialog"
                  (click)="goalActions.add()"
                >
                  {{ t('goal.create') }}
                </button>
              }
            </pn-empty-state>
          } @else {
            <pn-segmented
              [label]="t('goal.show')"
              [options]="segments()"
              [value]="segment()"
              (valueChange)="show($event)"
            />
            @if (shown().length) {
              <div class="ft-goal-grid">
                @for (goal of shown(); track goal.id) {
                  <ft-goal-card [goal]="goal" [tags]="tags(goal)" (open)="openGoal($event)" />
                }
              </div>
            } @else {
              <pn-empty-state icon="target" [title]="t('empty.goals.' + segment())" />
            }
          }
        } @else if (goals.error(); as error) {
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
export class GoalsPage {
  protected readonly goals = inject(GoalsService);
  protected readonly households = inject(HouseholdsService);
  protected readonly actions = inject(HouseholdActions);
  protected readonly goalActions = inject(GoalActions);
  protected readonly online = inject(Connectivity).online;
  private readonly format = inject(FormatService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);

  protected readonly homeUrl = HOME_URL;

  /** Without the rights the action is missing (ADR 0011). */
  protected readonly mayAdd = computed(() => this.goals.list() !== null && this.goals.mayCreate());
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  protected readonly segment = computed<Segment>(() =>
    this.query().get('show') === 'reached' ? 'reached' : 'active',
  );
  /** Reached: the current cycle is fully saved and, when repeating, not paid out yet. */
  private readonly split = computed(() => {
    const split: Record<Segment, GoalInfo[]> = { active: [], reached: [] };
    for (const goal of this.goals.list() ?? []) {
      split[goalProgress(goal).reached ? 'reached' : 'active'].push(goal);
    }
    return split;
  });
  protected readonly shown = computed(() => this.split()[this.segment()]);
  protected readonly segments = computed(() => {
    this.language.lang();
    return (['active', 'reached'] as const).map((value) => ({
      value,
      label: this.transloco.translate(`goal.segment.${value}`, { n: this.split()[value].length }),
    }));
  });
  protected readonly skeleton = delayedLoading(
    computed(() => this.goals.list() === null && this.goals.error() === null),
  );

  constructor() {
    readAgain(() => this.load());
    let household = this.households.activeId();
    effect(() => {
      const active = this.households.activeId();
      if (active === household) return;
      household = active;
      if (untracked(this.segment) !== 'active') this.show('active');
    });
    effect(() => {
      // Again when the user gets the right to see them.
      if (this.households.activeId() && this.goals.allowed()) untracked(() => this.load());
    });
  }

  /** The rhythm of a repeating goal, then its savings rates if the user can see them. */
  protected tags({ repeatRule, rates }: GoalInfo): string[] {
    const tags = repeatRule.type === 'none' ? [] : [this.format.rhythm(repeatRule)];
    if (rates?.single) tags.push(this.format.rate(rates.single));
    else if (rates?.activeCount) {
      tags.push(this.transloco.translate('rate.count', { n: rates.activeCount }));
    }
    return tags;
  }

  protected load(): void {
    void this.goals.load();
  }

  protected show(segment: string | undefined): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: segment === 'reached' ? { show: segment } : {},
      replaceUrl: true,
    });
  }

  protected openGoal(id: string): void {
    const state: GoalsPageState = { goalsUrl: this.router.url };
    void this.router.navigateByUrl(`/goals/${id}`, { state });
  }

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }
}
