import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  type OnInit,
  computed,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  BOOKING_NOTE_MAX_LENGTH,
  type BookingCreateRequest,
  type BookingType,
  type BookingWriteResponse,
  ErrorCode,
  type GoalInfo,
  MAX_BOOKING_CENTS,
  MIN_BOOKING_CENTS,
} from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnFieldGroup } from '@manni2805/pane/field-group';
import { PnSegmented } from '@manni2805/pane/segmented';
import { PnSelect } from '@manni2805/pane/select';
import { PnSheetOffline } from '@manni2805/pane/sheet';
import { PnTextArea } from '@manni2805/pane/text-area';
import { AmountField } from '../../building-blocks/amount-field/amount-field';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { hasErrorCode } from '../../core/api/api-error';
import { type Message, fieldMessage, fieldMessages } from '../../core/api/error-message';
import { rebalance } from '../../core/bookings/balance';
import { BookingsService } from '../../core/bookings/bookings.service';
import { clientId } from '../../core/client-id';
import { CLOCK } from '../../core/clock';
import { deviceDay } from '../../core/device-day';
import { FormatService } from '../../core/format/format.service';
import { GoalsService } from '../../core/goals/goals.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { sheetError } from '../household/household-feedback';
import { BookingDateField } from './booking-date-field';

/** What the form starts with. */
export interface BookingStart {
  householdId: string;
  /** Preselected (B04); with `null` the user chooses one (B03). */
  goal: GoalInfo | null;
  /** “Pay out now” fills in the saved amount. */
  amountCents: number | null;
}

/**
 * The fields that can show an error, each with the values its error is about: once one of them has
 * changed, the error no longer holds. Any other field error goes above the button.
 */
const ERROR_IS_ABOUT = {
  amountCents: ['amountCents', 'type', 'goalId'],
  bookingDate: ['bookingDate'],
  goalId: ['goalId'],
  note: ['note'],
} as const;
type Field = keyof typeof ERROR_IS_ABOUT;
const FIELDS = Object.keys(ERROR_IS_ABOUT) as Field[];
type Errors = Partial<Record<Field, Message>>;

let nextId = 0;

/**
 * The form of B03 and B04: a deposit into a savings goal or a withdrawal from it. `BookingSheet`
 * shows it and makes a new one each time it opens.
 *
 * The id of the booking is made with the form, so sending it again after a lost answer does not book
 * twice (ADR 0017); after the server has refused the time in it, the next try takes a new one.
 */
@Component({
  selector: 'ft-booking-form',
  imports: [
    AmountField,
    BookingDateField,
    PnBanner,
    PnButton,
    PnFieldGroup,
    PnSegmented,
    PnSelect,
    PnSheetOffline,
    PnTextArea,
    ReactiveFormsModule,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="ft-form" novalidate (submit)="save($event)" *transloco="let t">
      @let problems = errors();
      @let outcome = preview();
      <pn-field-group [label]="t('transaction.type')">
        <pn-segmented
          [label]="t('transaction.type')"
          [options]="[
            { value: 'in', label: t('transaction.typeIn') },
            { value: 'out', label: t('transaction.typeOut') },
          ]"
          [value]="type()"
          (valueChange)="type.set($event === 'out' ? 'out' : 'in')"
        />
      </pn-field-group>
      <ft-amount-field
        name="amount"
        [label]="t('transaction.amount')"
        [placeholder]="format.amountText(0)"
        [hint]="outcome.key ? t(outcome.key, outcome.params) : outcome.params.amount"
        [error]="problems.amountCents && t(problems.amountCents.key, problems.amountCents.params)"
        [formControl]="amount"
      />
      <ft-booking-date-field
        [error]="problems.bookingDate && t(problems.bookingDate.key, problems.bookingDate.params)"
        [(value)]="bookingDate"
      />
      <pn-select
        name="goal"
        [label]="t('transaction.goal')"
        [placeholder]="t('transaction.goalPlaceholder')"
        [options]="goalOptions()"
        [error]="problems.goalId && t(problems.goalId.key, problems.goalId.params)"
        [(value)]="goalId"
      />
      <pn-text-area
        name="note"
        [maxlength]="noteMax"
        [label]="t('transaction.note')"
        [placeholder]="t('transaction.notePlaceholder')"
        [hint]="t('transaction.noteHint', { max: noteMax })"
        [error]="problems.note && t(problems.note.key, problems.note.params)"
        [(value)]="note"
      />
      <div class="pn-sheet-actions">
        @if (!online()) {
          <p pnSheetOffline [id]="offlineId">{{ t('offline.sheetHint') }}</p>
        }
        @if (formError(); as error) {
          <pn-banner tone="danger" [title]="t('error.notSaved.title')">
            {{ t(error.key, error.params) }}
          </pn-banner>
        }
        <button
          pnButton
          type="submit"
          variant="filled"
          size="lg"
          block
          [loading]="showBusy()"
          [disabled]="busy() || !online()"
          [attr.aria-describedby]="online() ? null : offlineId"
        >
          {{ t(type() === 'in' ? 'transaction.saveDeposit' : 'transaction.saveWithdrawal') }}
        </button>
      </div>
    </form>
  `,
})
export class BookingForm implements OnInit {
  readonly start = input.required<BookingStart>();
  /** The title of the sheet follows it. */
  readonly type = model.required<BookingType>();
  readonly booked = output<BookingWriteResponse>();
  /** A try failed; the form shows why, unless the goals are gone (404). */
  readonly failed = output<unknown>();

  private readonly bookings = inject(BookingsService);
  private readonly goals = inject(GoalsService);
  private readonly households = inject(HouseholdsService);
  private readonly now = inject(CLOCK);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;

  protected readonly offlineId = `ft-booking-offline-${++nextId}`;
  protected readonly noteMax = BOOKING_NOTE_MAX_LENGTH;

  private id = clientId(this.now());
  protected readonly amount = new FormControl<number | null>(null, [
    Validators.required,
    Validators.min(MIN_BOOKING_CENTS),
    Validators.max(MAX_BOOKING_CENTS),
  ]);
  private readonly amountCents = toSignal(this.amount.valueChanges, { initialValue: null });
  protected readonly bookingDate = signal<string | undefined>(deviceDay(this.now()));
  protected readonly goalId = signal<string | undefined>(undefined);
  protected readonly note = signal('');
  private readonly values = computed(() => ({
    type: this.type(),
    amountCents: this.amountCents(),
    bookingDate: this.bookingDate(),
    goalId: this.goalId(),
    note: this.note(),
  }));

  /** The list of goals was read since the form opened. */
  private readonly goalsRead = signal(false);
  /** The goals to choose from; until the list is read, the preselected one is newer than the list. */
  private readonly choices = computed<GoalInfo[]>(() => {
    const { goal, householdId } = this.start();
    const list = (this.goals.list() ?? []).filter((one) => one.householdId === householdId);
    if (!goal || this.goalsRead()) return list;
    return list.some(({ id }) => id === goal.id)
      ? list.map((one) => (one.id === goal.id ? goal : one))
      : [...list, goal];
  });
  protected readonly goalOptions = computed(() =>
    this.choices().map(({ id, name }) => ({ value: id, label: name })),
  );
  private readonly goal = computed(() => this.choices().find(({ id }) => id === this.goalId()));

  /** What the goal has saved afterwards; `null` without a goal. */
  private readonly balance = computed(() => {
    const goal = this.goal();
    const entry = { type: this.type(), amountCents: this.amountCents() ?? 0 };
    return goal ? rebalance(goal.savedCents, null, entry) : null;
  });
  /** The saved amount of the goal would leave its range. */
  private readonly outOfRange = computed<Message | undefined>(() => {
    const problem = this.balance()?.problem;
    return problem && fieldMessage(problem.code, problem.params);
  });
  /** “+ €25.00 · Balance afterwards €105.00”, also before an amount is entered. */
  protected readonly preview = computed(() => {
    const type = this.type();
    const goal = this.goal();
    const balance = this.balance();
    const amount = this.format.signedMoney(this.amountCents() ?? 0, type);
    if (!goal || !balance) return { key: null, params: { amount } };
    const after = balance.savedCents;
    // The payout of the last cent ends the cycle of a repeating goal, reached or not.
    const restarts =
      type === 'out' && after === 0 && goal.savedCents > 0 && goal.repeatRule.type !== 'none';
    return {
      key: restarts ? 'transaction.balanceRestarts' : 'transaction.balanceAfterwards',
      params: { amount, balance: this.format.money(after) },
    };
  });

  /** The errors of the last try, with the values it was about. */
  private readonly refused = signal<{ errors: Errors; values: Record<string, unknown> }>({
    errors: {},
    values: {},
  });
  protected readonly errors = computed<Errors>(() => {
    const { errors, values } = this.refused();
    const now = this.values();
    const holding = FIELDS.filter((field) =>
      ERROR_IS_ABOUT[field].every((key) => values[key] === now[key]),
    ).map((field) => [field, errors[field]]);
    const shown = Object.fromEntries(holding) as Errors;
    return { ...shown, amountCents: this.outOfRange() ?? shown.amountCents };
  });
  protected readonly formError = signal<Message | null>(null);
  /** A booking is on its way. */
  readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);
  private readonly focusError = errorFocus();
  /** The goal as it was known at the first try. */
  private before: GoalInfo | null = null;

  ngOnInit(): void {
    const { goal, amountCents } = this.start();
    this.goalId.set(goal?.id);
    this.amount.setValue(amountCents);
    void this.readGoals();
  }

  /** The saved amounts limit a withdrawal, so they have to be up to date. */
  private async readGoals(): Promise<void> {
    await this.goals.load();
    const read = this.goals.list() !== null && this.goals.error() === null;
    if (read && this.households.activeId() === this.start().householdId) this.goalsRead.set(true);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online()) return;
    this.formError.set(null);
    this.amount.markAsTouched();
    const { type, amountCents, bookingDate, note } = this.values();
    const goal = this.goal();
    this.refuse({
      goalId: goal ? undefined : fieldMessage('IS_NOT_EMPTY'),
      bookingDate: bookingDate ? undefined : { key: 'transaction.dateMissing', params: {} },
    });
    const valid = this.amount.valid && !this.outOfRange();
    if (!goal || !bookingDate || amountCents === null || !valid) return this.focusError();

    if (this.before?.id !== goal.id) this.before = goal;
    const body: BookingCreateRequest = {
      id: this.id,
      goalId: goal.id,
      type,
      amountCents,
      bookingDate,
      note: note.trim() || null,
    };
    this.busy.set(true);
    try {
      const answer = await this.bookings.create(this.start().householdId, body, this.before);
      if (!this.destroyRef.destroyed) this.booked.emit(answer);
    } catch (error) {
      if (this.destroyRef.destroyed) return;
      this.showError(error);
      this.failed.emit(error);
    } finally {
      this.busy.set(false);
    }
  }

  private refuse(errors: Errors): void {
    this.refused.set({ errors, values: this.values() });
  }

  private showError(error: unknown): void {
    const fields = fieldMessages(error);
    if (fields['id']) this.id = clientId(this.now());
    this.refuse(fields);
    if (!FIELDS.some((field) => fields[field])) {
      this.formError.set(fields['id'] ?? sheetError(error));
    }
    // Stored by an earlier try, or the goal has changed: what the form knows is out of date.
    if (hasErrorCode(error, ErrorCode.ID_CONFLICT) || fields['goalId'] || fields['amountCents']) {
      void this.readGoals();
    }
    this.focusError();
  }
}
