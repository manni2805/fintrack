import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  type OnInit,
  computed,
  inject,
  input,
  linkedSignal,
  model,
  output,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  BOOKING_NOTE_MAX_LENGTH,
  type BookingCreateRequest,
  type BookingInfo,
  type BookingType,
  type BookingUpdateRequest,
  type BookingWriteResponse,
  ErrorCode,
  type GoalInfo,
  MAX_BOOKING_CENTS,
  MIN_BOOKING_CENTS,
  type RateInfo,
} from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnFieldGroup } from '@manni2805/pane/field-group';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PnSegmented } from '@manni2805/pane/segmented';
import { PnSelect } from '@manni2805/pane/select';
import { PnSheetOffline } from '@manni2805/pane/sheet';
import { PnTextArea } from '@manni2805/pane/text-area';
import { AmountField } from '../../building-blocks/amount-field/amount-field';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { hasErrorCode } from '../../core/api/api-error';
import { type Message, fieldMessage, fieldMessages } from '../../core/api/error-message';
import { type Balance, rebalance } from '../../core/bookings/balance';
import { BookingsService } from '../../core/bookings/bookings.service';
import { clientId } from '../../core/client-id';
import { CLOCK } from '../../core/clock';
import { FormatService } from '../../core/format/format.service';
import { GoalsService } from '../../core/goals/goals.service';
import { HouseholdDay } from '../../core/households/household-day';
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
  /** The booking to edit (B05); without one the form makes a new one. */
  booking?: BookingInfo;
  /** The savings rate that made the booking to edit, if the page knows it. */
  rate?: RateInfo | null;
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
/** What a booking of a completed cycle keeps. */
const KEPT_BY_CYCLE = ['type', 'amountCents', 'goalId'];
type Field = keyof typeof ERROR_IS_ABOUT;
const FIELDS = Object.keys(ERROR_IS_ABOUT) as Field[];
type Errors = Partial<Record<Field, Message>>;

let nextId = 0;

/**
 * The form of B03, B04 and B05: a deposit into a savings goal or a withdrawal from it, new or to be
 * edited. `BookingSheet` shows it and makes a new one each time it opens.
 *
 * The id of the booking is made with the form, so sending it again after a lost answer does not book
 * twice (ADR 0017); after the server has refused the time in it, the next try takes a new one.
 *
 * An edit sends only what has changed, and its limits start from what is saved without the booking.
 * A booking of a completed cycle keeps its type, amount and goal, which the form then only shows.
 */
@Component({
  selector: 'ft-booking-form',
  imports: [
    AmountField,
    BookingDateField,
    PnBanner,
    PnButton,
    PnFieldGroup,
    PnList,
    PnListRow,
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
      @if (booking()?.source === 'rate') {
        <pn-banner
          tone="info"
          [title]="
            rateText()
              ? t('transaction.fromRate', { rate: rateText() })
              : t('transaction.fromUnknownRate')
          "
        >
          {{ t('transaction.rateStays') }}
        </pn-banner>
      }
      @if (locked()) {
        <pn-list [footer]="t('transaction.cycleLocked')">
          <pn-list-row [title]="t('transaction.type')">
            <span pnValue>{{
              t(type() === 'in' ? 'transaction.deposit' : 'transaction.withdrawal')
            }}</span>
          </pn-list-row>
          <pn-list-row [title]="t('transaction.amount')">
            <span pnValue>{{ outcome.params.amount }}</span>
          </pn-list-row>
          <pn-list-row [title]="t('transaction.goal')">
            <span pnSubtitle class="ft-long-name">{{ goal()?.name }}</span>
          </pn-list-row>
        </pn-list>
      } @else {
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
      }
      <ft-booking-date-field
        [error]="problems.bookingDate && t(problems.bookingDate.key, problems.bookingDate.params)"
        [(value)]="bookingDate"
      />
      @if (!locked()) {
        <pn-select
          name="goal"
          [label]="t('transaction.goal')"
          [placeholder]="t('transaction.goalPlaceholder')"
          [options]="goalOptions()"
          [error]="problems.goalId && t(problems.goalId.key, problems.goalId.params)"
          [(value)]="goalId"
        />
      }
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
          [disabled]="busy() || !online() || !changed()"
          [attr.aria-describedby]="online() ? null : offlineId"
        >
          {{
            t(
              booking()
                ? 'common.saveChanges'
                : type() === 'in'
                  ? 'transaction.saveDeposit'
                  : 'transaction.saveWithdrawal'
            )
          }}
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
  protected readonly bookingDate = signal<string | undefined>(inject(HouseholdDay).today());
  protected readonly goalId = signal<string | undefined>(undefined);
  protected readonly note = signal('');
  private readonly values = computed(() => ({
    type: this.type(),
    amountCents: this.amountCents(),
    bookingDate: this.bookingDate(),
    goalId: this.goalId(),
    note: this.note().trim() || null,
  }));

  /** The booking to edit as the form started with it; `null` for a new one. */
  protected readonly booking = computed(() => this.start().booking ?? null);
  /** The booking as it is stored now: its amount counts for the limits. */
  private readonly stored = linkedSignal(() => this.booking());
  protected readonly rateText = computed(() => {
    const rate = this.start().rate;
    return rate && this.format.rate(rate);
  });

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
  protected readonly goal = computed(() => this.choices().find(({ id }) => id === this.goalId()));
  /** The goal that the booking to edit is in. */
  private readonly storedGoal = computed(() =>
    this.choices().find(({ id }) => id === this.stored()?.goalId),
  );
  /** The booking to edit belongs to a completed cycle. */
  protected readonly locked = computed(() => {
    const goal = this.storedGoal();
    return goal !== undefined && goal.cycleNo !== this.stored()?.cycleNo;
  });

  /** What an edit sends, also the fields of an earlier try: its answer may have got lost. */
  private readonly changes = computed<BookingUpdateRequest>(() => {
    const booking = this.booking();
    const changed = Object.entries(this.values()).filter(
      ([key, value]) =>
        (value !== booking?.[key as keyof BookingInfo] || this.tried().includes(key)) &&
        !(this.locked() && KEPT_BY_CYCLE.includes(key)),
    );
    return Object.fromEntries(changed) as BookingUpdateRequest;
  });
  private readonly tried = signal<readonly string[]>([]);
  protected readonly changed = computed(
    () => this.booking() === null || Object.keys(this.changes()).length > 0,
  );

  /** What the goal has saved afterwards; `null` without a goal. */
  private readonly balance = computed(() => {
    const goal = this.goal();
    const stored = this.stored();
    const entry = { type: this.type(), amountCents: this.amountCents() ?? 0 };
    return goal
      ? rebalance(goal.savedCents, stored?.goalId === goal.id ? stored : null, entry)
      : null;
  });
  /** The saved amount of the goal would leave its range, or that of the goal the booking leaves. */
  private readonly outOfRange = computed<Errors>(() => {
    if (this.locked()) return {};
    const message = (problem?: Balance['problem']) =>
      problem && fieldMessage(problem.code, problem.params);
    const left = this.storedGoal();
    const leaves = left !== undefined && this.goalId() !== left.id;
    return {
      amountCents: message(this.balance()?.problem),
      goalId: leaves ? message(rebalance(left.savedCents, this.stored(), null).problem) : undefined,
    };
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
    const { amountCents, goalId } = this.outOfRange();
    return {
      ...shown,
      amountCents: amountCents ?? shown.amountCents,
      goalId: goalId ?? shown.goalId,
    };
  });
  protected readonly formError = signal<Message | null>(null);
  /** A booking is on its way. */
  readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);
  private readonly focusError = errorFocus();
  /** The goals as they were known at the first try with each of them. */
  private readonly before = new Map<string, GoalInfo>();

  ngOnInit(): void {
    const { goal, amountCents, booking } = this.start();
    this.goalId.set(goal?.id);
    this.amount.setValue(amountCents);
    if (booking) {
      this.bookingDate.set(booking.bookingDate);
      this.note.set(booking.note ?? '');
    }
    void this.read();
  }

  /** The saved amounts and the stored booking set the limits, so they have to be up to date. */
  private async read(): Promise<void> {
    const booking = this.booking();
    const [, stored] = await Promise.all([
      this.goals.load(),
      // Without an answer the booking stays as it was; saving says when it is gone.
      booking && this.bookings.get(booking.id).catch(() => null),
    ]);
    const read = this.goals.list() !== null && this.goals.error() === null;
    if (!read || this.households.activeId() !== this.start().householdId) return;
    if (stored) this.stored.set(stored);
    this.goalsRead.set(true);
    if (!this.locked()) return;
    // Completed while the form was open: what cannot change is shown as it is stored.
    const { type, amountCents, goalId } = this.stored() ?? this.values();
    this.type.set(type);
    this.amount.setValue(amountCents);
    this.goalId.set(goalId);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online() || !this.changed()) return;
    this.formError.set(null);
    this.amount.markAsTouched();
    const { type, amountCents, bookingDate, note } = this.values();
    const goal = this.goal();
    this.refuse({
      goalId: goal ? undefined : fieldMessage('IS_NOT_EMPTY'),
      bookingDate: bookingDate ? undefined : { key: 'transaction.dateMissing', params: {} },
    });
    const { amountCents: tooMuch, goalId: staysAway } = this.outOfRange();
    const valid = this.amount.valid && !tooMuch && !staysAway;
    if (!goal || !bookingDate || amountCents === null || !valid) return this.focusError();

    const body = { goalId: goal.id, type, amountCents, bookingDate, note };
    this.busy.set(true);
    try {
      const answer = await this.send(body, goal);
      if (!this.destroyRef.destroyed) this.booked.emit(answer);
    } catch (error) {
      if (this.destroyRef.destroyed) return;
      this.showError(error);
      this.failed.emit(error);
    } finally {
      this.busy.set(false);
    }
  }

  private send(values: Omit<BookingCreateRequest, 'id'>, goal: GoalInfo) {
    for (const one of [goal, this.storedGoal()]) {
      if (one && !this.before.has(one.id)) this.before.set(one.id, one);
    }
    const booking = this.booking();
    if (booking) {
      const changes = this.changes();
      this.tried.set(Object.keys(changes));
      return this.bookings.update(booking, changes, [...this.before.values()]);
    }
    const before = this.before.get(goal.id) ?? goal;
    return this.bookings.create(this.start().householdId, { id: this.id, ...values }, before);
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
    const outdated =
      hasErrorCode(error, ErrorCode.ID_CONFLICT) || hasErrorCode(error, ErrorCode.CYCLE_COMPLETED);
    if (outdated || fields['goalId'] || fields['amountCents']) void this.read();
    this.focusError();
  }
}
