import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import type { BookingInfo, BookingWriteResponse, GoalInfo, RateInfo } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnAmount } from '@manni2805/pane/amount';
import { PnCard } from '@manni2805/pane/card';
import { PnDialogComponent } from '@manni2805/pane/dialog';
import { PnIcon } from '@manni2805/pane/icon';
import { PnIconButton } from '@manni2805/pane/icon-button';
import { PnIconGroup } from '@manni2805/pane/icon-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { type PnMenuItem, PnMenu, PnMenuTrigger } from '@manni2805/pane/menu';
import { PnSectionHeader } from '@manni2805/pane/section-header';
import { PnSkeleton } from '@manni2805/pane/skeleton';
import { PnTooltip } from '@manni2805/pane/tooltip';
import { LoadProblem } from '../../building-blocks/load-problem/load-problem';
import { delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { OfflineBanner } from '../../building-blocks/offline-banner/offline-banner';
import { PageHeader } from '../../building-blocks/page-header/page-header';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import { BookingsService } from '../../core/bookings/bookings.service';
import { FormatService } from '../../core/format/format.service';
import { GoalsService } from '../../core/goals/goals.service';
import { HouseholdRecordPage } from '../../core/households/household-record';
import { HouseholdsService } from '../../core/households/households.service';
import type { Message } from '../../core/api/error-message';
import { Connectivity } from '../../core/network/connectivity';
import { LanguageService } from '../../i18n/language.service';
import { NotificationBell } from '../notifications/notification-bell';
import { BookingActions } from './booking-actions';
import { BookingLink } from './booking-link';
import { BookingSheet } from './booking-sheet';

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
    BookingSheet,
    LoadProblem,
    NotificationBell,
    OfflineBanner,
    PageHeader,
    PnAmount,
    PnCard,
    PnDialogComponent,
    PnIcon,
    PnIconButton,
    PnIconGroup,
    PnList,
    PnListRow,
    PnMenu,
    PnMenuTrigger,
    PnSectionHeader,
    PnSkeleton,
    PnTooltip,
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
      <ft-page-header [title]="title" (navigate)="leave()">
        <pn-icon-group pnTrailing [label]="t('transaction.one')">
          <ft-notification-bell />
          @if (menuItems().length > 0) {
            <pn-tooltip side="start" [label]="t('common.moreActions')">
              <button
                pnIconButton
                variant="plain"
                icon="more"
                [label]="t('common.moreActions')"
                [pnMenuTrigger]="menu"
              ></button>
              <!-- Only with its trigger: without one Pane shows a menu in place. -->
              <pn-menu #menu [label]="title" [items]="menuItems()" />
            </pn-tooltip>
          }
        </pn-icon-group>
      </ft-page-header>
      <pn-dialog
        [title]="t('transaction.delete.refused')"
        [open]="refusalOpen()"
        [actions]="[{ label: t('account.delete.understood'), onClick: closeRefusal }]"
        (closed)="closeRefusal()"
      >
        @if (refusal(); as reason) {
          {{ t(reason.key, reason.params) }}
        }
      </pn-dialog>
      <div class="ft-page">
        @if (booking(); as current) {
          @if (!online()) {
            <ft-offline-banner />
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
                  <span pnValue class="ft-long-name">{{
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
          <ft-load-problem [error]="problem" (retry)="load()" (back)="leave()" />
        }
      </div>
      @if (parts(); as shown) {
        <ft-booking-sheet [goal]="shown.goal" (booked)="onBooked($event)" (outdated)="load()" />
      }
    </ng-container>
  `,
})
export class BookingPage {
  private readonly bookings = inject(BookingsService);
  private readonly goals = inject(GoalsService);
  private readonly households = inject(HouseholdsService);
  private readonly router = inject(Router);
  private readonly link = inject(BookingLink);
  private readonly actions = inject(BookingActions);
  private readonly focus = inject(PageFocus);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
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

  /** “More actions”: only once the goal is known, and with the right to change it (ADR 0011). */
  protected readonly menuItems = computed<PnMenuItem[]>(() => {
    this.language.lang();
    const goal = this.parts()?.goal;
    if (!goal || !this.goals.mayChange(goal)) return [];
    return [
      {
        label: this.transloco.translate('common.edit'),
        icon: 'edit',
        disabled: !this.online() || this.deleting(),
        onSelect: () => this.edit(),
      },
      {
        label: this.transloco.translate('common.delete'),
        icon: 'trash',
        destructive: true,
        disabled: !this.online() || this.deleting(),
        onSelect: () => void this.remove(goal),
      },
    ];
  });
  /** A delete is asked about or on its way. */
  private readonly deleting = signal(false);
  /** Why the booking cannot be deleted; kept while the dialog closes. */
  protected readonly refusal = signal<Message | null>(null);
  protected readonly refusalOpen = signal(false);
  protected readonly closeRefusal = (): void => this.refusalOpen.set(false);
  private readonly bookingSheet = viewChild(BookingSheet);

  constructor() {
    // The history can lead back here after a delete, where “Undo” is still offered.
    this.bookings.restored.pipe(takeUntilDestroyed()).subscribe(({ booking }) => {
      if (this.page.shows(booking)) this.load();
    });
  }

  private edit(): void {
    const booking = this.booking();
    if (booking) this.bookingSheet()?.edit(booking, this.parts()?.rate ?? null);
  }

  private async remove(goal: GoalInfo): Promise<void> {
    const booking = this.booking();
    if (!booking) return;
    this.deleting.set(true);
    const reopens = await this.actions.reopensCycle(booking, goal);
    const result = this.page.shows(booking)
      ? await this.actions.remove(booking, goal, reopens)
      : undefined;
    this.deleting.set(false);
    if (!result || !this.page.shows(booking)) return;
    if (result === 'deleted') {
      await this.leave();
      this.focus.keep();
      return;
    }
    if (result !== 'gone') {
      this.refusal.set(result);
      this.refusalOpen.set(true);
    }
    // Something has changed since the page was read.
    this.load();
  }

  /**
   * Shows what the edit did; after “Pay out now” (B08) another booking was made, which can only
   * change the goal here. The rate stays known, also when the booking has moved to another goal.
   */
  protected onBooked({ booking, goals }: BookingWriteResponse): void {
    if (booking.id === this.booking()?.id) this.page.record.set(booking);
    const goal = goals.find(({ id }) => id === this.booking()?.goalId);
    this.page.parts.update((parts) => (parts && goal ? { ...parts, goal } : parts));
    if (this.page.isReading()) this.load();
  }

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
  protected leave(): Promise<void> {
    const booking = this.booking();
    return this.link.leave(booking ? `/goals/${booking.goalId}` : '/goals');
  }
}
