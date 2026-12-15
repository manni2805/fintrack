import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import type { BookingInfo, GoalInfo, RateInfo } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnAmount } from '@manni2805/pane/amount';
import { PnBanner } from '@manni2805/pane/banner';
import { PnCard } from '@manni2805/pane/card';
import { PnIcon } from '@manni2805/pane/icon';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { BookingsService } from '../../core/bookings/bookings.service';
import { FormatService } from '../../core/format/format.service';
import { GoalsService } from '../../core/goals/goals.service';
import { HouseholdRecordPage } from '../../core/households/household-record';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { BookingLink } from './booking-link';

/** What S05 shows besides the booking itself. */
interface BookingParts {
  goal: GoalInfo;
  /**
   * The savings rate that made the booking; `null` for one made by hand, and when it is not known:
   * deleted, hidden from the user, or the booking has moved to another goal since.
   */
  rate: RateInfo | null;
}

/**
 * S05 · Transaction: one deposit or withdrawal in detail. A booking the user cannot see does not
 * exist (404, ADR 0011).
 */
@Component({
  selector: 'ft-booking-page',
  imports: [
    LoadProblem,
    PageHeader,
    PnAmount,
    PnBanner,
    PnCard,
    PnIcon,
    PnList,
    PnListRow,
    PnSectionHeader,
    PnSkeleton,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      @let type = booking()?.type;
      @let title =
        t(
          type
            ? type === 'in'
              ? 'transaction.deposit'
              : 'transaction.withdrawal'
            : 'transaction.one'
        );
      <ft-page-header [title]="title" (navigate)="goBack()" />
      <div class="ft-page">
        @if (booking(); as current) {
          @if (!online()) {
            <pn-banner tone="warning" [title]="t('offline.title')">
              {{ t('offline.sheetHint') }}
            </pn-banner>
          }
          <div class="ft-booking-head">
            <span class="ft-goal-icon">
              <pn-icon
                [name]="current.type === 'in' ? 'arrow-down-left' : 'arrow-up-right'"
                [size]="24"
              />
            </span>
            <p class="t-numeral">
              <pn-amount>{{ format.signedMoney(current.amountCents, current.type) }}</pn-amount>
            </p>
            <p class="ft-muted">{{ title }}</p>
          </div>
          <pn-list>
            @if (parts(); as shown) {
              <pn-list-row
                chevron
                [title]="
                  hasCycles()
                    ? t('transaction.goal') + ' · ' + t('goal.cycle', { n: current.cycleNo })
                    : t('transaction.goal')
                "
                (click)="go('/goals/' + shown.goal.id)"
              >
                <span pnSubtitle class="ft-long-name">{{ shown.goal.name }}</span>
              </pn-list-row>
            }
            <pn-list-row
              [title]="t('transaction.date')"
              [subtitle]="format.weekday(current.bookingDate)"
            >
              <span pnValue>{{ format.date(current.bookingDate) }}</span>
            </pn-list-row>
          </pn-list>
          @if (current.note; as note) {
            <section>
              <pn-section-header [title]="t('transaction.noteTitle')" />
              <pn-card
                ><p class="ft-note">{{ note }}</p></pn-card
              >
            </section>
          }
          <section>
            <pn-section-header [title]="t('goal.details')" />
            <pn-list>
              <pn-list-row [title]="t('transaction.source')" [subtitle]="rateText()">
                <span pnValue>{{
                  t(current.source === 'rate' ? 'rate.name' : 'transaction.manual')
                }}</span>
              </pn-list-row>
              <pn-list-row
                [title]="t('transaction.created')"
                [subtitle]="format.moment(current.createdAt)"
              >
                @if (isShared()) {
                  <span pnValue>{{
                    current.createdByName === null
                      ? t('household.invitation.deletedUser')
                      : t('transaction.createdBy', { name: current.createdByName })
                  }}</span>
                }
              </pn-list-row>
              @if (current.editedAt; as editedAt) {
                <pn-list-row
                  [title]="t('transaction.changed')"
                  [subtitle]="format.moment(editedAt)"
                />
              }
            </pn-list>
          </section>
        } @else if (!error()) {
          <div [attr.aria-busy]="true">
            @if (skeleton()) {
              <pn-skeleton variant="block" height="240" />
            }
          </div>
        }
        @if (error(); as problem) {
          <ft-load-problem [error]="problem" (retry)="load()" (back)="goBack()" />
        }
      </div>
    </ng-container>
  `,
})
export class BookingPage {
  private readonly bookings = inject(BookingsService);
  private readonly goals = inject(GoalsService);
  private readonly households = inject(HouseholdsService);
  private readonly router = inject(Router);
  private readonly link = inject(BookingLink);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  private readonly page = new HouseholdRecordPage<BookingInfo, BookingParts>({
    get: (id) => this.bookings.get(id),
    parts: async (booking) => {
      const [goal, rate] = await Promise.all([
        this.goals.get(booking.goalId),
        this.rateOf(booking),
      ]);
      return { goal, rate };
    },
    listUrl: '/goals',
  });

  protected readonly booking = this.page.record;
  protected readonly parts = this.page.parts;
  protected readonly error = this.page.error;
  protected readonly skeleton = delayedLoading(this.page.loading);
  /** The goal repeats, or has had more than one cycle before that was changed. */
  protected readonly hasCycles = computed(() => {
    const goal = this.parts()?.goal;
    return goal !== undefined && (goal.repeatRule.type !== 'none' || goal.cycleNo > 1);
  });
  /** Who made a booking is only a question where there is more than one member. */
  protected readonly isShared = computed(() => this.households.active()?.isPrivate === false);
  protected readonly rateText = computed(() => {
    const rate = this.parts()?.rate;
    return rate ? this.format.rate(rate) : undefined;
  });

  /** The API has no address for a single rate, so this asks for the rates of the goal. */
  private async rateOf({ goalId, householdId, rateId }: BookingInfo): Promise<RateInfo | null> {
    if (rateId === null) return null;
    const rates = await this.goals.rates({ id: goalId, householdId });
    return rates.find(({ id }) => id === rateId) ?? null;
  }

  protected load(): void {
    void this.page.load();
  }

  protected go(url: string): void {
    void this.router.navigateByUrl(url);
  }

  /** Where the user came from; after a direct visit the goal of the booking. */
  protected goBack(): void {
    const booking = this.booking();
    void this.link.leave(booking ? `/goals/${booking.goalId}` : '/goals');
  }
}
