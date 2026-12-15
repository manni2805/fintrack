import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { BookingType, BookingWriteResponse, GoalInfo } from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnSheet, PnSheetComponent, type PnSheetRef } from '@manni2805/pane/sheet';
import { PnToast } from '@manni2805/pane/toast';
import { SessionService } from '../../core/auth/session.service';
import { FormatService } from '../../core/format/format.service';
import { GoalsService } from '../../core/goals/goals.service';
import { HouseholdFeedback, isGone } from '../household/household-feedback';
import { BookingForm, type BookingStart } from './booking-form';
import { GoalReachedSheet } from './goal-reached-sheet';

/** A little longer than the exit motion of a Pane sheet. */
const CLOSED_AFTER_MS = 400;

/**
 * B03 and B04 · Deposit and withdraw, on the page of a savings goal (S03): put it into the page and
 * call `start()`. It says in a toast how a booking ended and congratulates when the goal is reached
 * (B08). `PnSheet.open()` cannot change its title (Pane candidate), and here it follows the type,
 * so the sheet is declared.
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
      [title]="t(type() === 'in' ? 'transaction.doDeposit' : 'transaction.doWithdraw')"
      [open]="open()"
      (closed)="close()"
    >
      <!-- A new form for each start, with a new booking id. -->
      @for (start of starts(); track start) {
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
  /** The goal of the page: preselected, and not named in the toast. */
  readonly goal = input.required<GoalInfo>();
  readonly booked = output<BookingWriteResponse>();
  /** The page may no longer show what is stored, e.g. after an answer that got lost. */
  readonly outdated = output();

  private readonly goals = inject(GoalsService);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly format = inject(FormatService);
  private readonly sheet = inject(PnSheet);
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);

  protected readonly open = signal(false);
  protected readonly type = signal<BookingType>('in');
  /** What the form started with; empty without a form. */
  protected readonly starts = signal<BookingStart[]>([]);
  private readonly form = viewChild(BookingForm);
  /** A try has failed since the sheet was opened. */
  private hasFailed = false;
  private congratulation?: ReturnType<typeof setTimeout>;
  private reachedSheet?: PnSheetRef<'payOut'>;

  constructor() {
    // The form stays during the exit motion, and as long as its booking is on its way.
    effect((onCleanup) => {
      if (this.open() || this.form()?.busy()) return;
      const timer = setTimeout(() => {
        // Opened again a moment ago, before this effect ran again.
        if (!this.open()) this.starts.set([]);
      }, CLOSED_AFTER_MS);
      onCleanup(() => clearTimeout(timer));
    });
    const subscription = inject(SessionService).ended.subscribe(() => this.discard());
    inject(DestroyRef).onDestroy(() => {
      subscription.unsubscribe();
      this.endCongratulation();
    });
  }

  /** Opens an empty form, or the one whose booking is still on its way. */
  start(type: BookingType): void {
    this.begin(type, this.goal(), null);
  }

  private begin(type: BookingType, goal: GoalInfo, amountCents: number | null): void {
    if (!this.form()?.busy()) {
      this.endCongratulation();
      this.hasFailed = false;
      this.type.set(type);
      this.starts.set([{ householdId: goal.householdId, goal, amountCents }]);
    }
    this.open.set(true);
  }

  protected close(): void {
    this.open.set(false);
    if (this.hasFailed) this.outdated.emit();
    this.hasFailed = false;
  }

  protected onBooked(answer: BookingWriteResponse): void {
    this.hasFailed = false;
    this.open.set(false);
    this.booked.emit(answer);
    const { booking, goals, events } = answer;
    const goal = goals.find(({ id }) => id === booking.goalId);
    const event = events.find(({ goalId }) => goalId === booking.goalId)?.type;
    const name = goal?.name ?? '';
    if (goal && event === 'goalReached') {
      this.congratulation = setTimeout(() => void this.congratulate(goal), CLOSED_AFTER_MS);
    } else if (event === 'cycleRestarted') {
      this.feedback.done('transaction.restarted', { name, zero: this.format.money(0) });
    } else {
      const key = booking.type === 'in' ? 'depositSaved' : 'withdrawalSaved';
      if (booking.goalId === this.goal().id) this.feedback.done(`transaction.${key}`);
      else this.feedback.done(`transaction.${key}For`, { name });
    }
  }

  /** The form shows the error itself, unless the sheet is closed or the goals are gone. */
  protected onFailed(error: unknown): void {
    this.hasFailed = true;
    const gone = isGone(error);
    if (gone) {
      this.feedback.notice('goal.listGone');
      void this.goals.load();
    } else if (!this.open()) {
      void this.feedback.failed(error);
    }
    if (gone || !this.open()) this.close();
  }

  /** B08, after the form has left; “Pay out now” opens the form again with everything saved. */
  private async congratulate(goal: GoalInfo): Promise<void> {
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

  /** The session has ended: nothing that was entered stays (E5). */
  private discard(): void {
    this.open.set(false);
    this.starts.set([]);
    this.hasFailed = false;
    this.endCongratulation();
  }
}
