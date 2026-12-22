import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  type OnInit,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  COUNT_BELOW_EXECUTED,
  DATE_IN_PAST,
  END_BEFORE_START,
  type GoalInfo,
  MAX_CALENDAR_DATE,
  MAX_RATE_CENTS,
  MAX_RATE_END_COUNT,
  MAX_REPEAT_EVERY,
  MIN_RATE_CENTS,
  type RateEndRule,
  type RateInfo,
  type RateRhythm,
  type RateUpdateRequest,
  type RateWriteResponse,
  type RepeatRule,
  isCalendarDate,
} from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnDateField } from '@manni2805/pane/date-field';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnSheetOffline } from '@manni2805/pane/sheet';
import { AmountField } from '../../building-blocks/amount-field/amount-field';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { HouseholdDayNote } from '../../building-blocks/household-day-note/household-day-note';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { type Message, fieldMessage, fieldMessages } from '../../core/api/error-message';
import { clientId } from '../../core/client-id';
import { CLOCK } from '../../core/clock';
import { FormatService } from '../../core/format/format.service';
import { Connectivity } from '../../core/network/connectivity';
import { HouseholdDay } from '../../core/households/household-day';
import { RatesService } from '../../core/rates/rates.service';
import { RepeatField } from '../goals/repeat-field';
import { sheetError } from '../household/household-feedback';
import { RateEndField } from './rate-end-field';
import { type RateValues, rateOutlook, ratePreview } from './rate-outlook';

/** What the form starts with. */
export interface RateStart {
  /** The goal of the rate as the page knows it. */
  goal: GoalInfo;
  /** The rate to edit (B07); without one the form makes a new one. */
  rate?: RateInfo;
}

/**
 * The fields that can show an error, each with the values its error is about: once one of them has
 * changed, the error no longer holds. Any other field error goes above the button.
 */
const ERROR_IS_ABOUT = {
  amountCents: ['amountCents'],
  rhythm: ['rhythm'],
  startDate: ['startDate'],
  endRule: ['endRule', 'startDate'],
} as const;
type Field = keyof typeof ERROR_IS_ABOUT;
const FIELDS = Object.keys(ERROR_IS_ABOUT) as Field[];
type Errors = Partial<Record<Field, Message>>;

/** The values of the form; `null` or `undefined` is missing or not valid. */
interface FormValues {
  amountCents: number | null;
  rhythm: RepeatRule | undefined;
  startDate: string;
  endRule: RateEndRule;
}

let nextId = 0;

/** Whether two values of the form are the same; a rhythm and an end have parts. */
function same(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return a === b;
  const [x, y] = [a, b] as [Record<string, unknown>, Record<string, unknown>];
  return [...Object.keys(x), ...Object.keys(y)].every((part) => x[part] === y[part]);
}

/**
 * The form of B06 and B07: a savings rate for a goal, new or to be edited. `RateSheet` shows it and
 * makes a new one each time it opens. Below the fields it says what the rate will do.
 *
 * The id of the rate is made with the form, so sending it again after a lost answer does not create a
 * second one (ADR 0017); after the server has refused the time in it, the next try takes a new one.
 * “Today” is the day of the household (ADR 0032).
 *
 * An edit sends only what has changed, so a first deposit in the past can stay as it is. “End savings
 * rate” asks before it ends the rate.
 */
@Component({
  selector: 'ft-rate-form',
  imports: [
    AmountField,
    HouseholdDayNote,
    NgTemplateOutlet,
    PnBanner,
    PnButton,
    PnDateField,
    PnSheetOffline,
    RateEndField,
    ReactiveFormsModule,
    RepeatField,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="ft-form" novalidate (submit)="save($event)" *transloco="let t">
      @let problems = errors();
      @if (start().rate; as rate) {
        <p>{{ t('rate.bookedSoFar', { n: rate.executedCount }) }}</p>
      } @else {
        <p class="ft-long-name">{{ t('rate.for', { name: start().goal.name }) }}</p>
      }
      <ft-amount-field
        name="amount"
        [label]="t('rate.field.amount')"
        [placeholder]="format.amountText(0)"
        [error]="problems.amountCents && t(problems.amountCents.key, problems.amountCents.params)"
        [formControl]="amount"
      />
      <ft-repeat-field
        always
        [error]="problems.rhythm && t(problems.rhythm.key, problems.rhythm.params)"
        [(value)]="rhythm"
      />
      <pn-date-field
        name="startDate"
        [label]="t('rate.field.startDate')"
        [min]="today()"
        [max]="maxDate"
        [error]="problems.startDate && t(problems.startDate.key, problems.startDate.params)"
        [(value)]="startDate"
      />
      <ft-household-day-note />
      <ft-rate-end-field
        [goalRepeats]="start().goal.repeatRule.type !== 'none'"
        [min]="startDate()"
        [error]="problems.endRule && t(problems.endRule.key, problems.endRule.params)"
        [(value)]="endRule"
      />
      <ng-template #sentences>
        @for (sentence of preview(); track sentence.key) {
          {{ t(sentence.key, sentence.params) }}
        }
      </ng-template>
      @if (preview().length > 0 && !endsRate()) {
        <p class="ft-rate-preview t-footnote" [id]="previewId">
          <ng-container [ngTemplateOutlet]="sentences" />
        </p>
      }
      <div class="pn-sheet-actions">
        @if (!online()) {
          <p pnSheetOffline [id]="offlineId">{{ t('offline.sheetHint') }}</p>
        }
        @if (endsRate()) {
          <pn-banner class="ft-rate-preview" tone="warning" [id]="previewId">
            <ng-container [ngTemplateOutlet]="sentences" />
          </pn-banner>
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
          [loading]="showSaving()"
          [disabled]="busy() || !online() || !changed()"
          [attr.aria-describedby]="online() ? (preview().length > 0 ? previewId : null) : offlineId"
        >
          {{ t(start().rate ? 'common.saveChanges' : 'rate.add') }}
        </button>
        @if (start().rate; as rate) {
          <button
            #endButton
            pnButton
            type="button"
            variant="destructive"
            size="lg"
            block
            aria-haspopup="dialog"
            [loading]="showEnding()"
            [disabled]="busy() || !online()"
            [attr.aria-describedby]="online() ? null : offlineId"
            (click)="end(rate)"
          >
            {{ t('rate.endNow.action') }}
          </button>
        }
      </div>
    </form>
  `,
})
export class RateForm implements OnInit {
  readonly start = input.required<RateStart>();
  readonly saved = output<RateWriteResponse>();
  /** A try failed; the form shows why, unless the goal or the rate is gone (404). */
  readonly failed = output<unknown>();

  private readonly rates = inject(RatesService);
  private readonly now = inject(CLOCK);
  private readonly day = inject(HouseholdDay);
  private readonly dialog = inject(PnDialog);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;

  private readonly number = ++nextId;
  protected readonly offlineId = `ft-rate-offline-${this.number}`;
  protected readonly previewId = `ft-rate-preview-${this.number}`;
  protected readonly maxDate = MAX_CALENDAR_DATE;

  private id = clientId(this.now());
  /** Read again with every try: the sheet can be open past midnight. */
  protected readonly today = signal(this.day.today());
  protected readonly amount = new FormControl<number | null>(null, [
    Validators.required,
    Validators.min(MIN_RATE_CENTS),
    Validators.max(MAX_RATE_CENTS),
  ]);
  private readonly amountCents = toSignal(this.amount.valueChanges, { initialValue: null });
  protected readonly rhythm = signal<RepeatRule | undefined>({ type: 'monthly' });
  protected readonly startDate = signal(this.today());
  protected readonly endRule = signal<RateEndRule>({ type: 'never' });
  private readonly values = computed<FormValues>(() => ({
    amountCents: this.amountCents(),
    rhythm: this.rhythm(),
    startDate: this.startDate(),
    endRule: this.endRule(),
  }));

  /** What is missing or not possible; the amount field checks itself. */
  private readonly problems = computed<Errors>(() => {
    const { rhythm, startDate, endRule } = this.values();
    return {
      ...(!rhythm && { rhythm: { key: 'goal.everyInvalid', params: { max: MAX_REPEAT_EVERY } } }),
      ...((!isCalendarDate(startDate) ||
        (startDate < this.today() && startDate !== this.start().rate?.startDate)) && {
        startDate: fieldMessage(DATE_IN_PAST),
      }),
      ...endProblem(endRule, startDate, this.start().rate?.executedCount ?? 0),
    };
  });
  /** The values as the API takes them; `null` while something is missing. */
  private readonly valid = computed<RateValues | null>(() => {
    const { amountCents, rhythm, startDate, endRule } = this.values();
    const amount = amountCents ?? 0;
    const inRange = amount >= MIN_RATE_CENTS && amount <= MAX_RATE_CENTS;
    if (!inRange || !rhythm || rhythm.type === 'none') return null;
    if (Object.keys(this.problems()).length > 0) return null;
    return { amountCents: amount, rhythm: rhythm as RateRhythm, startDate, endRule };
  });
  /** What the rate will do; `null` until the form is complete. */
  protected readonly outlook = computed(() => {
    const values = this.valid();
    const { goal, rate } = this.start();
    return values && rateOutlook(values, goal, this.today(), rate);
  });
  /** Saving ends the rate to edit: a warning next to the button, so that it is always in view. */
  protected readonly endsRate = computed(
    () => this.start().rate !== undefined && this.outlook()?.ends === true,
  );
  /** The outlook in sentences. */
  protected readonly preview = computed(() => {
    const values = this.valid();
    const outlook = this.outlook();
    const { goal, rate } = this.start();
    if (!values || !outlook) return [];
    return ratePreview(values, outlook, { goal, isNew: !rate, format: this.format });
  });

  /** What an edit sends, also the fields of an earlier try: its answer may have got lost. */
  private readonly changedKeys = computed(() => {
    const { rate } = this.start();
    const values = this.values();
    return (Object.keys(values) as Field[]).filter(
      (key) => !rate || !same(values[key], rate[key]) || this.tried().includes(key),
    );
  });
  private readonly tried = signal<readonly Field[]>([]);
  protected readonly changed = computed(() => this.changedKeys().length > 0);

  /** The errors of the last try, with the values it was about. */
  private readonly refused = signal<{ errors: Errors; values: FormValues | null }>({
    errors: {},
    values: null,
  });
  protected readonly errors = computed<Errors>(() => {
    const { errors, values } = this.refused();
    const now = this.values();
    const holding = FIELDS.filter((field) =>
      ERROR_IS_ABOUT[field].every((key) => same(values?.[key], now[key])),
    );
    return Object.fromEntries(holding.map((field) => [field, errors[field]])) as Errors;
  });
  protected readonly formError = signal<Message | null>(null);
  /** What is on its way. */
  private readonly sending = signal<'save' | 'end' | null>(null);
  readonly busy = computed(() => this.sending() !== null);
  protected readonly showSaving = delayedLoading(
    computed(() => this.sending() === 'save'),
    LOADING_DELAY.button,
  );
  protected readonly showEnding = delayedLoading(
    computed(() => this.sending() === 'end'),
    LOADING_DELAY.button,
  );
  private readonly endButton = viewChild('endButton', { read: ElementRef<HTMLElement> });
  private readonly focusError = errorFocus();

  ngOnInit(): void {
    const { rate } = this.start();
    if (!rate) return;
    this.amount.setValue(rate.amountCents);
    this.rhythm.set(rate.rhythm);
    this.startDate.set(rate.startDate);
    this.endRule.set(rate.endRule);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online() || !this.changed()) return;
    this.formError.set(null);
    this.today.set(this.day.today());
    this.amount.markAsTouched();
    this.refuse(this.problems());
    const values = this.valid();
    if (!values) return this.focusError();
    await this.run('save', () => this.send(values));
  }

  /** Asks, then ends the rate for good; what was changed in the form is dropped. */
  protected async end(rate: RateInfo): Promise<void> {
    const t = (key: string) => this.transloco.translate<string>(key);
    const confirmed = await this.dialog.confirm({
      title: t('rate.endNow.title'),
      text: t('rate.endNow.text'),
      confirmLabel: t('rate.endNow.action'),
      cancelLabel: t('common.cancel'),
      kind: 'destructive',
    });
    if (!confirmed || this.destroyRef.destroyed || this.busy() || !this.online()) return;
    this.formError.set(null);
    await this.run('end', () => this.rates.end(rate.id));
  }

  private async run(
    action: 'save' | 'end',
    request: () => Promise<RateWriteResponse>,
  ): Promise<void> {
    this.sending.set(action);
    try {
      const answer = await request();
      if (!this.destroyRef.destroyed) this.saved.emit(answer);
    } catch (error) {
      if (this.destroyRef.destroyed) return;
      this.showError(error);
      this.focusError(action === 'end' ? this.endButton()?.nativeElement : undefined);
      this.failed.emit(error);
    } finally {
      this.sending.set(null);
    }
  }

  private send(values: RateValues): Promise<RateWriteResponse> {
    const { goal, rate } = this.start();
    if (!rate) return this.rates.create(goal, { id: this.id, ...values });
    const keys = this.changedKeys();
    this.tried.set(keys);
    const changes: RateUpdateRequest = Object.fromEntries(keys.map((key) => [key, values[key]]));
    return this.rates.update(rate, changes, goal);
  }

  private refuse(errors: Errors): void {
    this.refused.set({ errors, values: this.values() });
  }

  private showError(error: unknown): void {
    const fields = fieldMessages(error);
    if (fields['id']) this.id = clientId(this.now());
    // An error in a part, e.g. `endRule.date`, belongs to the field of the whole.
    const errors = Object.fromEntries(
      Object.entries(fields).map(([path, message]) => [path.split('.')[0], message]),
    ) as Errors;
    this.refuse(errors);
    if (!FIELDS.some((field) => errors[field])) {
      this.formError.set(fields['id'] ?? sheetError(error));
    }
  }
}

/** Why a rate that has booked `executedCount` deposits cannot end like this, if so. */
function endProblem(endRule: RateEndRule, startDate: string, executedCount: number): Errors {
  if (endRule.type === 'date' && (!isCalendarDate(endRule.date) || endRule.date < startDate)) {
    return { endRule: fieldMessage(END_BEFORE_START) };
  }
  if (endRule.type === 'count' && (endRule.count < 1 || endRule.count > MAX_RATE_END_COUNT)) {
    return { endRule: { key: 'goal.everyInvalid', params: { max: MAX_RATE_END_COUNT } } };
  }
  if (endRule.type === 'count' && endRule.count < executedCount) {
    return { endRule: fieldMessage(COUNT_BELOW_EXECUTED, { executedCount }) };
  }
  return {};
}
