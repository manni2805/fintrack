import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import { type GoalInfo, goalProgress } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnEmptyState } from '@manni2805/pane/empty-state';
import { PnSegmented } from '@manni2805/pane/segmented';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { GoalCard } from '../../building-blocks/goal/goal-card';
import { HouseholdSwitcher } from '../../building-blocks/household-switcher/household-switcher';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { HOME_URL } from '../../core/auth/session.service';
import { FormatService } from '../../core/format/format.service';
import { GoalsService } from '../../core/goals/goals.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { LanguageService } from '../../i18n/language.service';
import { HouseholdActions } from '../household/household-actions';

type Segment = 'active' | 'reached';

/**
 * S02 · Savings goals: the goals of the active household, split into active and reached, in the
 * order of the API. The page reads the list whenever it opens or the household changes; a member
 * who cannot see the goals finds a page that does not exist (404, ADR 0011).
 */
@Component({
  selector: 'ft-goals-page',
  imports: [
    GoalCard,
    HouseholdSwitcher,
    LoadProblem,
    PageHeader,
    PnBanner,
    PnEmptyState,
    PnSegmented,
    PnSkeleton,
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
      </ft-page-header>
      <div class="ft-page">
        @if (goals.list(); as list) {
          @if (!online()) {
            <pn-banner tone="warning" [title]="t('offline.title')">
              {{ t('offline.sheetHint') }}
            </pn-banner>
          } @else if (goals.error(); as error) {
            <ft-load-problem [error]="error" (retry)="load()" />
          }
          @if (list.length === 0) {
            <pn-empty-state icon="target" [title]="t('empty.goals.title')" />
          } @else {
            <pn-segmented [label]="t('goal.show')" [options]="segments()" [(value)]="segment" />
            @if (shown().length) {
              <div class="ft-goal-grid">
                @for (goal of shown(); track goal.id) {
                  <ft-goal-card [goal]="goal" [tags]="tags(goal)" (open)="go('/goals/' + $event)" />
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
  protected readonly online = inject(Connectivity).online;
  private readonly format = inject(FormatService);
  private readonly router = inject(Router);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);

  protected readonly homeUrl = HOME_URL;

  protected readonly segment = signal<string>('active');
  /** Reached: the current cycle is fully saved and, when repeating, not paid out yet. */
  private readonly split = computed(() => {
    const split: Record<Segment, GoalInfo[]> = { active: [], reached: [] };
    for (const goal of this.goals.list() ?? []) {
      split[goalProgress(goal).reached ? 'reached' : 'active'].push(goal);
    }
    return split;
  });
  protected readonly shown = computed(
    () => this.split()[this.segment() === 'reached' ? 'reached' : 'active'],
  );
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
    effect(() => {
      const household = this.households.activeId();
      untracked(() => {
        this.segment.set('active');
        if (household) this.load();
      });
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

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }
}
