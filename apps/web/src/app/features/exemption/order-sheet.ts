import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  BANKS,
  BANK_NAME_MAX_LENGTH,
  type BankKey,
  ErrorCode,
  type ExemptionHolderPerson,
  assessmentOf,
  exemptionAllowanceCents,
  isBankKey,
} from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { type PnSelectOption, PnSelect } from '@manni2805/pane/select';
import { PN_SHEET_DATA, PnSheetOffline } from '@manni2805/pane/sheet';
import { PnTextField } from '@manni2805/pane/text-field';
import { AmountField } from '../../building-blocks/amount-field/amount-field';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { ApiError, hasErrorCode } from '../../core/api/api-error';
import {
  type Message,
  errorMessage,
  fieldMessage,
  fieldMessages,
  nameError,
} from '../../core/api/error-message';
import { clientId } from '../../core/client-id';
import { CLOCK } from '../../core/clock';
import { ExemptionService } from '../../core/exemption/exemption.service';
import { FormatService } from '../../core/format/format.service';
import { Connectivity } from '../../core/network/connectivity';
import { LanguageService } from '../../i18n/language.service';
import { isGone, sheetError } from '../household/household-feedback';
import { SheetOutcome } from './sheet-outcome';

export interface OrderSheetData {
  householdId: string;
  /** Whose order: one person, or the two of a couple. */
  persons: ExemptionHolderPerson[];
  taxYear: number;
}
export type OrderSheetResult = 'saved';

/** The value of the bank select for a bank that is not in the catalogue. */
const OTHER_BANK = 'other';
/** The fields that can show an error of the API, with the value it is about. */
type Field = 'bankKey' | 'bankName' | 'amountCents';
type Errors = Partial<Record<Field, Message>>;
type Values = Record<Field, unknown>;

let nextId = 0;

/**
 * B12 · Add exemption order. The year is created together with its first order, not by looking at it.
 *
 * The ids of the order and of the year are made with the sheet, so sending the form again after a lost
 * answer, or after only the order failed, creates nothing twice (ADR 0017); after the server has
 * refused the time in them, the next try takes new ones.
 */
@Component({
  selector: 'ft-order-sheet',
  imports: [
    AmountField,
    PnBanner,
    PnButton,
    PnSelect,
    PnSheetOffline,
    PnTextField,
    ReactiveFormsModule,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="ft-form" novalidate (submit)="save($event)" *transloco="let t">
      @let problems = errors();
      <p class="t-body ft-long-name">
        {{ t('exemption.orderForm.about', { year: data.taxYear, name: names }) }}
        @if (allowance(); as allowanceCents) {
          · {{ t('exemption.orderForm.allowance', { allowanceCents }) }}
        }
      </p>
      <pn-select
        name="bank"
        [label]="t('account.field.bank')"
        [placeholder]="t('exemption.orderForm.bankPlaceholder')"
        [options]="banks()"
        [hint]="t('exemption.orderForm.bankHint', { year: data.taxYear })"
        [error]="problems.bankKey && t(problems.bankKey.key, problems.bankKey.params)"
        [(value)]="bank"
      />
      @if (bank() === other) {
        <pn-text-field
          name="bankName"
          autocomplete="off"
          [maxlength]="bankNameMax"
          [label]="t('account.field.bankName')"
          [error]="problems.bankName && t(problems.bankName.key, problems.bankName.params)"
          [(value)]="bankName"
        />
      }
      @let sums = distribution();
      <ft-amount-field
        name="amount"
        [label]="t('exemption.orderForm.amount')"
        [placeholder]="format.amountText(0)"
        [hint]="sums ? t('exemption.orderForm.free', sums) : undefined"
        [error]="problems.amountCents && t(problems.amountCents.key, problems.amountCents.params)"
        [formControl]="amount"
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
          [loading]="showSaving()"
          [disabled]="busy() || !online()"
          [attr.aria-describedby]="online() ? null : offlineId"
        >
          {{ t('exemption.orderForm.add') }}
        </button>
      </div>
    </form>
  `,
})
export class OrderSheet {
  protected readonly data = inject(PN_SHEET_DATA) as OrderSheetData;
  private readonly exemption = inject(ExemptionService);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
  private readonly now = inject(CLOCK);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  private readonly outcome = new SheetOutcome<OrderSheetResult>(this.data.householdId, () =>
    this.read(),
  );

  protected readonly offlineId = `ft-order-offline-${++nextId}`;
  protected readonly bankNameMax = BANK_NAME_MAX_LENGTH;
  protected readonly other = OTHER_BANK;
  protected readonly names = this.data.persons.map(({ name }) => name).join(' & ');
  private readonly personIds = this.data.persons.map(({ id }) => id);

  private yearId = clientId(this.now());
  private readonly orderId = signal(clientId(this.now()));
  protected readonly bank = signal<string | undefined>(undefined);
  protected readonly bankName = signal('');
  protected readonly amount = new FormControl<number | null>(null, [
    Validators.required,
    Validators.min(1),
  ]);
  private readonly amountCents = toSignal(this.amount.valueChanges, {
    initialValue: this.amount.value,
  });
  /** The form as the API takes it. */
  private readonly values = computed(() => {
    const bank = this.bank();
    return {
      bankKey: isBankKey(bank) ? bank : null,
      bankName: bank === OTHER_BANK ? this.bankName().trim() : null,
      amountCents: this.amountCents(),
    };
  });

  /** The year of the order; `null` as long as it does not exist. */
  private readonly year = computed(() => {
    const [first = ''] = this.personIds;
    const year = this.exemption.yearWith(first, this.data.taxYear);
    const persons = year?.holder.persons ?? [];
    const same =
      persons.length === this.personIds.length &&
      persons.every(({ id }) => this.personIds.includes(id));
    return same ? year : null;
  });
  private readonly orders = computed(() => {
    const year = this.year();
    return (year && this.exemption.year(year.id)?.orders) ?? [];
  });
  /** The order as it is stored now, also by a try whose answer got lost. */
  private readonly stored = computed(
    () => this.orders().find(({ id }) => id === this.orderId()) ?? null,
  );
  protected readonly allowance = computed(
    () =>
      this.year()?.allowanceCents ??
      exemptionAllowanceCents(
        this.exemption.allowances() ?? [],
        this.data.taxYear,
        assessmentOf(this.personIds),
      ),
  );
  /** What the other orders have, and what they leave for this one; `null` without the allowance. */
  protected readonly distribution = computed(() => {
    const allowanceCents = this.allowance();
    if (allowanceCents === undefined) return null;
    const distributedCents =
      (this.year()?.distributedCents ?? 0) - (this.stored()?.amountCents ?? 0);
    return { distributedCents, freeCents: allowanceCents - distributedCents };
  });

  private readonly ownBanks = signal<readonly BankKey[]>([]);
  /** The banks of the user, then the others, in the order of the catalogue. */
  protected readonly banks = computed<PnSelectOption[]>(() => {
    this.language.lang();
    const own = this.ownBanks();
    const taken = this.orders()
      .filter(({ id }) => id !== this.orderId())
      .map(({ bankKey }) => bankKey);
    const isOwn = ({ key }: { key: BankKey }) => own.includes(key);
    return [
      ...[...BANKS.filter(isOwn), ...BANKS.filter((bank) => !isOwn(bank))].map(({ key, name }) => ({
        value: key,
        label: name,
        disabled: taken.includes(key),
      })),
      { value: OTHER_BANK, label: this.transloco.translate('account.field.otherBank') },
    ];
  });

  /** The errors of the last try, with the values they are about. */
  private readonly refused = signal<{ errors: Errors; values: Values | null }>({
    errors: {},
    values: null,
  });
  protected readonly errors = computed<Errors>(() => {
    const { errors, values } = this.refused();
    const now = this.values();
    const holds = (field: Field) => (values?.[field] === now[field] ? errors[field] : undefined);
    return {
      bankKey: holds('bankKey'),
      bankName: holds('bankName'),
      amountCents: this.tooMuch() ?? holds('amountCents'),
    };
  });
  /** The amount is more than what is free, as far as the app knows. */
  private readonly tooMuch = computed(() => {
    const free = this.distribution()?.freeCents;
    const amount = this.amountCents();
    return free !== undefined && amount !== null && amount > free ? overFree(free) : undefined;
  });
  protected readonly formError = signal<Message | null>(null);
  protected readonly busy = signal(false);
  protected readonly showSaving = delayedLoading(this.busy, LOADING_DELAY.button);
  private readonly focusError = errorFocus();

  constructor() {
    const year = this.year();
    void this.exemption.loadAllowances();
    void this.exemption.ownBanks(this.data.householdId).then((keys) => this.ownBanks.set(keys));
    // The sums and the banks that are taken have to be up to date.
    if (year) void this.exemption.loadYear(year.id);
  }

  /** Reads everything the limits come from again. */
  private async read(): Promise<void> {
    await this.exemption.refresh();
    const year = this.year();
    if (year) await this.exemption.loadYear(year.id);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online()) return;
    this.formError.set(null);
    this.amount.markAsTouched();
    const { bankKey, bankName, amountCents } = this.values();
    this.refuse({
      bankKey: this.bank() === undefined ? fieldMessage('IS_NOT_EMPTY') : undefined,
      bankName: (bankName !== null && nameError(bankName, this.bankNameMax)) || undefined,
    });
    const { bankKey: noBank, bankName: noName, amountCents: wrong } = this.errors();
    if (noBank || noName || wrong || amountCents === null || this.amount.invalid) {
      return this.focusError();
    }
    this.busy.set(true);
    try {
      const { householdId, taxYear } = this.data;
      const { yearId, personIds } = this;
      const year =
        this.year() ??
        (await this.exemption.startYear(householdId, { id: yearId, taxYear, personIds }));
      const id = this.orderId();
      await this.exemption.addOrder(year.id, { id, bankKey, bankName, amountCents });
      this.outcome.done('saved', 'exemption.orderForm.added');
    } catch (error) {
      this.failed(error, amountCents);
    } finally {
      this.busy.set(false);
    }
  }

  private failed(error: unknown, amountCents: number): void {
    const fields = fieldMessages(error);
    if (fields['personIds']) return this.outcome.gone('exemption.person.gone');
    if (!this.outcome.failed(error)) return;
    if (fields['id']) {
      this.yearId = clientId(this.now());
      this.orderId.set(clientId(this.now()));
    }
    const errors = { ...fields, ...this.limitError(error, amountCents) } as Errors;
    this.refuse(errors);
    if (isGone(error)) {
      // The year was deleted elsewhere: without it the next try starts a new one.
      void this.read();
      this.formError.set({
        key: 'exemption.orderForm.yearGone',
        params: { year: this.data.taxYear },
      });
    } else if (!errors.bankKey && !errors.bankName && !errors.amountCents) {
      this.formError.set(fields['id'] ?? sheetError(error));
    }
    this.focusError();
  }

  /** The refusals that are about one field, although the API answers them for the whole order. */
  private limitError(error: unknown, amountCents: number): Errors {
    if (hasErrorCode(error, ErrorCode.EXEMPTION_BANK_TAKEN)) {
      return { [this.bank() === OTHER_BANK ? 'bankName' : 'bankKey']: errorMessage(error) };
    }
    if (error instanceof ApiError && hasErrorCode(error, ErrorCode.EXEMPTION_ALLOWANCE_EXCEEDED)) {
      // The sum of the API has the order in it.
      const { allowanceCents, distributedCents } = error.params;
      return {
        amountCents: overFree(Number(allowanceCents) - Number(distributedCents) + amountCents),
      };
    }
    return {};
  }

  private refuse(errors: Errors): void {
    this.refused.set({ errors, values: this.values() });
  }
}

const overFree = (freeCents: number): Message =>
  freeCents > 0
    ? { key: 'exemption.orderForm.tooMuch', params: { freeCents } }
    : { key: 'exemption.orderForm.nothingFree', params: {} };
