import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type {
  BookingInfo,
  BookingType,
  BookingWriteResponse,
  GoalInfo,
  RateInfo,
} from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnSheet, PnSheetComponent, type PnSheetRef } from '@manni2805/pane/sheet';
import { PnToast } from '@manni2805/pane/toast';
import { SessionService } from '../../core/auth/session.service';
import { HouseholdsService } from '../../core/households/households.service';
import { FormatService } from '../../core/format/format.service';
import { GoalsService } from '../../core/goals/goals.service';
import { CLOSED_AFTER_MS, FormSheet } from '../household/form-sheet';
import { HouseholdFeedback } from '../household/household-feedback';
import { BookingForm, type BookingStart } from './booking-form';
import { GoalReachedSheet } from './goal-reached-sheet';

/**
 * B03 and B04 · Deposit and withdraw, on the overview (S01, without a goal: the user chooses one) and
 * on the page of a savings goal (S03), and B05 · Edit transaction on the page of a booking (S05): put
 * it into the page and call `start()` or `edit()`. It says in a
 * toast how that ended and congratulates when a goal is reached (B08). `PnSheet.open()` cannot change
 * its title (Pane candidate), and here it follows the type, so the sheet is declared.
 *
 * A booking that is on its way when the sheet is closed still ends in a toast.
 */
@Component({
  selector: 'ft-booking-sheet',
  imports: [BookingForm, PnSheetComponent, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <pn-sheet
      *transloco="let t"
      [title]="
        t(
          editing()
            ? 'transaction.edit'
            : type() === 'in'
              ? 'transaction.doDeposit'
              : 'transaction.doWithdraw'
        )
      "
      [open]="forms.open()"
      (closed)="forms.close()"
    >
      <!-- A new form for each start, with a new booking id. -->
      @for (start of forms.starts(); track start) {
        <ft-booking-form
          [start]="start"
          [(type)]="type"
          (booked)="onBooked($event)"
          (failed)="onFailed($event)"
        />
      }
    </pn-sheet>
  `,
})
export class BookingSheet {
  /** The goal of the page: preselected, and not named in the toast. Without one the user chooses. */
  readonly goal = input<GoalInfo | null>(null);
  readonly booked = output<BookingWriteResponse>();
  /** The page may no longer show what is stored, e.g. after an answer that got lost. */
  readonly outdated = output();

  private readonly goals = inject(GoalsService);
  private readonly households = inject(HouseholdsService);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly format = inject(FormatService);
  private readonly sheet = inject(PnSheet);
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);

  private readonly form = viewChild(BookingForm);
  protected readonly forms = new FormSheet<BookingStart>({
    busy: () => this.form()?.busy() ?? false,
    outdated: () => this.outdated.emit(),
  });
  protected readonly type = signal<BookingType>('in');
  protected readonly editing = computed(() => this.forms.starts()[0]?.booking !== undefined);
  private congratulation?: ReturnType<typeof setTimeout>;
  private reachedSheet?: PnSheetRef<'payOut'>;

  constructor() {
    const subscription = inject(SessionService).ended.subscribe(() => this.endCongratulation());
    inject(DestroyRef).onDestroy(() => {
      subscription.unsubscribe();
      this.endCongratulation();
    });
  }

  /** Opens an empty form, or the one whose booking is still on its way. */
  start(type: BookingType): void {
    this.begin(type, this.goal(), null);
  }

  /** Opens the form with a booking of the goal; `rate` made it, if it is known. */
  edit(booking: BookingInfo, rate: RateInfo | null): void {
    this.begin(booking.type, this.goal(), booking.amountCents, { booking, rate });
  }

  private begin(
    type: BookingType,
    goal: GoalInfo | null,
    amountCents: number | null,
    edited: Pick<BookingStart, 'booking' | 'rate'> = {},
  ): void {
    const householdId = goal?.householdId ?? this.households.activeId();
    if (householdId === null) return;
    const start = { householdId, goal, amountCents, ...edited };
    if (!this.forms.start(start)) return;
    this.endCongratulation();
    this.type.set(type);
  }

  protected onBooked(answer: BookingWriteResponse): void {
    this.forms.done();
    this.booked.emit(answer);
    const { booking, goals, events } = answer;
    // Taking a withdrawal out of a goal can reach that one, too; the goal of the booking comes first.
    const event = events.find(({ goalId }) => goalId === booking.goalId) ?? events[0];
    const goal = goals.find(({ id }) => id === (event?.goalId ?? booking.goalId));
    const name = goal?.name ?? '';
    if (goal && event?.type === 'goalReached') {
      this.congratulate(goal);
    } else if (event?.type === 'cycleRestarted') {
      this.feedback.done('transaction.restarted', { name, zero: this.format.money(0) });
    } else if (this.editing()) {
      this.feedback.done('transaction.updated');
    } else {
      const key = booking.type === 'in' ? 'depositSaved' : 'withdrawalSaved';
      if (booking.goalId === this.goal()?.id) this.feedback.done(`transaction.${key}`);
      else this.feedback.done(`transaction.${key}For`, { name });
    }
  }

  protected onFailed(error: unknown): void {
    const gone = this.forms.failed(error, this.editing() ? 'transaction.gone' : 'goal.listGone');
    if (gone) void this.goals.load();
  }

  /** B08 for a goal that was reached, once the sheet that did it has left the screen. */
  congratulate(goal: GoalInfo): void {
    this.endCongratulation();
    this.congratulation = setTimeout(() => void this.showReached(goal), CLOSED_AFTER_MS);
  }

  /** “Pay out now” opens the form with everything saved. */
  private async showReached(goal: GoalInfo): Promise<void> {
    this.toast.dismiss();
    this.reachedSheet = this.sheet.open<'payOut'>(GoalReachedSheet, goal, {
      title: this.transloco.translate('goal.reached'),
    });
    const result = await this.reachedSheet.closed;
    if (result === 'payOut') this.begin('out', goal, goal.savedCents);
  }

  private endCongratulation(): void {
    clearTimeout(this.congratulation);
    this.reachedSheet?.close();
  }
}
