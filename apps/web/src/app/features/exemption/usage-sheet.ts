import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  EXEMPTION_USAGE_NOTE_MAX_LENGTH,
  ErrorCode,
  type ExemptionOrderInfo,
  type ExemptionUsageInfo,
  type ExemptionUsageUpdateRequest,
  type ExemptionYearDetail,
  exemptionUsageDateError,
} from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnDateField } from '@manni2805/pane/date-field';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnSelect } from '@manni2805/pane/select';
import { PN_SHEET_DATA, PnSheetOffline } from '@manni2805/pane/sheet';
import { PnTextField } from '@manni2805/pane/text-field';
import { AmountField } from '../../building-blocks/amount-field/amount-field';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { ApiError, hasErrorCode, toApiError } from '../../core/api/api-error';
import { type Message, fieldMessage, fieldMessages } from '../../core/api/error-message';
import { clientId } from '../../core/client-id';
import { CLOCK } from '../../core/clock';
import { ExemptionUsagesService } from '../../core/exemption/exemption-usages.service';
import { ExemptionService } from '../../core/exemption/exemption.service';
import { FormatService } from '../../core/format/format.service';
import { Connectivity } from '../../core/network/connectivity';
import { accountBank } from '../accounts/account-view';
import { isGone, sheetError } from '../household/household-feedback';
import { SheetOutcome } from './sheet-outcome';
import { usageDays } from './usage-days';
import { UsageUndo } from './usage-undo';

export interface UsageSheetData {
  householdId: string;
  /** The year with its orders, as the page knows it; it has started. */
  year: ExemptionYearDetail;
  /** The order the usage is of; without one the user chooses it. */
  orderId?: string;
  /** The usage to edit, of `orderId`; without one the sheet adds one. */
  usage?: ExemptionUsageInfo;
}
export type UsageSheetResult = 'saved' | 'deleted';

/** The fields that can show an error. */
type Field = 'orderId' | 'amountCents' | 'usageDate' | 'note';
type Errors = Partial<Record<Field, Message>>;
type Values = Record<Field, unknown>;

let nextId = 0;

/**
 * B13 · Enter usage and B14 · Edit usage: how much of an exemption order the bank has used.
 *
 * The id of the usage is made with the sheet, so sending the form again after a lost answer creates
 * nothing twice (ADR 0017); after the server has refused the time in it, the next try takes a new one.
 * An edit sends only what has changed, or deletes the usage, which “Undo” can bring back. The order of a usage cannot be changed, and its account is not
 * shown and never sent, so it stays as it is.
 */
@Component({
  selector: 'ft-usage-sheet',
  imports: [
    AmountField,
    PnBanner,
    PnButton,
    PnDateField,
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
      @if (data.orderId) {
        @if (order(); as shown) {
          <p class="t-body ft-long-name">
            {{
              t('exemption.usageForm.about', {
                bank: bankOf(shown),
                usedCents: shown.usedCents,
                amountCents: shown.amountCents,
              })
            }}
          </p>
        }
      } @else {
        <pn-select
          name="order"
          [label]="t('exemption.usageForm.order')"
          [placeholder]="t('exemption.usageForm.orderPlaceholder')"
          [options]="orderOptions()"
          [error]="problems.orderId && t(problems.orderId.key, problems.orderId.params)"
          [(value)]="orderId"
        />
      }
      @let amountHint = hint();
      <ft-amount-field
        name="amount"
        [label]="t('exemption.usageForm.amount')"
        [placeholder]="format.amountText(0)"
        [hint]="t(amountHint.key, amountHint.params)"
        [error]="problems.amountCents && t(problems.amountCents.key, problems.amountCents.params)"
        [formControl]="amount"
      />
      <pn-date-field
        name="usageDate"
        [label]="t('exemption.usageForm.date')"
        [min]="days()?.min"
        [max]="days()?.max"
        [error]="problems.usageDate && t(problems.usageDate.key, problems.usageDate.params)"
        [(value)]="usageDate"
      />
      <pn-text-field
        name="note"
        autocomplete="off"
        [maxlength]="noteMax"
        [label]="t('exemption.usageForm.note')"
        [placeholder]="t('exemption.usageForm.notePlaceholder')"
        [hint]="t('exemption.usageForm.noteHint', { max: noteMax })"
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
          [loading]="showSaving()"
          [disabled]="busy() || !online() || !changed()"
          [attr.aria-describedby]="online() ? null : offlineId"
        >
          {{ t(usage ? 'common.saveChanges' : 'exemption.usageForm.add') }}
        </button>
        @if (usage; as edited) {
          <button
            #deleteButton
            pnButton
            type="button"
            variant="destructive"
            size="lg"
            block
            aria-haspopup="dialog"
            [loading]="showDeleting()"
            [disabled]="busy() || !online() || !order()"
            [attr.aria-describedby]="online() ? null : offlineId"
            (click)="remove(edited)"
          >
            {{ t('exemption.usageForm.delete.action') }}
          </button>
        }
      </div>
    </form>
  `,
})
export class UsageSheet {
  protected readonly data = inject(PN_SHEET_DATA) as UsageSheetData;
  /** The usage to edit; `null` when adding one. */
  protected readonly usage = this.data.usage ?? null;
  private readonly exemption = inject(ExemptionService);
  private readonly usages = inject(ExemptionUsagesService);
  private readonly undo = inject(UsageUndo);
  private readonly dialog = inject(PnDialog);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly now = inject(CLOCK);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  private readonly outcome = new SheetOutcome<UsageSheetResult>(this.data.householdId, () =>
    this.usages.refresh(this.data.year.id),
  );

  protected readonly offlineId = `ft-usage-offline-${++nextId}`;
  protected readonly noteMax = EXEMPTION_USAGE_NOTE_MAX_LENGTH;
  protected readonly bankOf = accountBank;
  private readonly taxYear = this.data.year.taxYear;

  private readonly year = computed(() => this.exemption.year(this.data.year.id) ?? this.data.year);
  protected readonly orderOptions = computed(() =>
    this.year().orders.map((order) => ({ value: order.id, label: accountBank(order) ?? '' })),
  );

  private id = clientId(this.now());
  protected readonly orderId = signal<string | undefined>(this.data.orderId ?? this.onlyOrder());
  protected readonly amount = new FormControl<number | null>(this.usage?.amountCents ?? null, [
    Validators.required,
    Validators.min(1),
  ]);
  private readonly amountCents = toSignal(this.amount.valueChanges, {
    initialValue: this.amount.value,
  });
  protected readonly usageDate = signal(
    this.usage?.usageDate ?? usageDays(this.taxYear, this.now())?.max ?? '',
  );
  protected readonly note = signal(this.usage?.note ?? '');
  /** Read again with every change: the sheet can be open past midnight. */
  protected readonly days = computed(() => {
    this.usageDate();
    return usageDays(this.taxYear, this.now());
  });
  private readonly values = computed(() => ({
    orderId: this.orderId(),
    amountCents: this.amountCents(),
    usageDate: this.usageDate(),
    note: this.note().trim() || null,
  }));

  /** What an edit sends, also the fields of an earlier try: its answer may have got lost. */
  private readonly changes = computed<ExemptionUsageUpdateRequest>(() => {
    const { amountCents, usageDate, note } = this.values();
    const { usage } = this;
    const tried = this.tried();
    const changed = (key: keyof ExemptionUsageUpdateRequest, value: unknown) =>
      key in tried || value !== usage?.[key];
    return {
      ...(changed('amountCents', amountCents) && { amountCents: amountCents ?? undefined }),
      ...(changed('usageDate', usageDate) && { usageDate }),
      ...(changed('note', note) && { note }),
    };
  });
  private readonly tried = signal<ExemptionUsageUpdateRequest>({});
  protected readonly changed = computed(
    () => this.usage === null || Object.keys(this.changes()).length > 0,
  );

  protected readonly order = computed(() =>
    this.year().orders.find(({ id }) => id === this.orderId()),
  );
  /** What the usage to edit has in the sum of its order now. */
  private readonly storedCents = signal(this.usage?.amountCents ?? 0);
  /** What the other usages leave of the order; `null` without an order. */
  private readonly freeCents = computed(() => {
    const order = this.order();
    return order ? order.amountCents - order.usedCents + this.storedCents() : null;
  });
  protected readonly hint = computed<Message>(() => {
    const free = this.freeCents();
    const amount = this.amountCents();
    const text = (key: string, params = {}): Message => ({
      key: `exemption.usageForm.${key}`,
      params,
    });
    if (free === null) return text('amountHint');
    if (amount === null) return text('free', { freeCents: free });
    return text('freeAfter', { freeCents: Math.max(free - amount, 0) });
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
      orderId: holds('orderId'),
      // How much is free depends on the order.
      amountCents:
        this.tooMuch() ?? (values?.orderId === now.orderId ? holds('amountCents') : undefined),
      usageDate: holds('usageDate'),
      note: holds('note'),
    };
  });
  /** The amount is more than what is free, as far as the app knows. */
  private readonly tooMuch = computed(() => {
    const free = this.freeCents();
    const amount = this.amountCents();
    return free !== null && amount !== null && amount > free ? overFree(free) : undefined;
  });
  protected readonly formError = signal<Message | null>(null);
  /** What is on its way. */
  private readonly sending = signal<'save' | 'delete' | null>(null);
  protected readonly busy = computed(() => this.sending() !== null);
  protected readonly showSaving = delayedLoading(
    computed(() => this.sending() === 'save'),
    LOADING_DELAY.button,
  );
  protected readonly showDeleting = delayedLoading(
    computed(() => this.sending() === 'delete'),
    LOADING_DELAY.button,
  );
  /** The answer to a delete got lost: it may have worked. */
  private deleteLost = false;
  private readonly deleteButton = viewChild('deleteButton', { read: ElementRef<HTMLElement> });
  private readonly focusError = errorFocus();

  constructor() {
    // The sums and the stored amount set the limit, so they have to be up to date.
    void this.exemption.loadYear(this.data.year.id);
    void this.readStored();
  }

  private onlyOrder(): string | undefined {
    const { orders } = this.data.year;
    return orders.length === 1 ? orders[0]?.id : undefined;
  }

  /** Without an answer the amount stays as it was; saving says when the usage is gone. */
  private async readStored(): Promise<void> {
    if (!this.usage) return;
    try {
      this.storedCents.set((await this.usages.get(this.usage.id)).amountCents);
    } catch {
      // See above.
    }
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online() || !this.changed()) return;
    this.formError.set(null);
    this.amount.markAsTouched();
    const { amountCents, usageDate, note } = this.values();
    const order = this.order();
    const wrongDay = exemptionUsageDateError(usageDate, this.taxYear, this.now());
    this.refuse({
      orderId: order ? undefined : fieldMessage('IS_NOT_EMPTY'),
      usageDate: wrongDay ? fieldMessage(wrongDay, { taxYear: this.taxYear }) : undefined,
    });
    if (!order || wrongDay || amountCents === null || this.amount.invalid || this.tooMuch()) {
      return this.focusError();
    }
    this.sending.set('save');
    try {
      if (this.usage) {
        this.tried.set(this.changes());
        await this.usages.update(order, this.usage.id, this.changes());
        return this.outcome.done('saved', 'exemption.usageForm.updated');
      }
      await this.usages.add(order, { id: this.id, amountCents, usageDate, note });
      this.outcome.done('saved', 'exemption.usageForm.added');
    } catch (error) {
      this.failed(error);
    } finally {
      this.sending.set(null);
    }
  }

  /** Asks, then deletes the usage; what was changed in the form is dropped. */
  protected async remove(usage: ExemptionUsageInfo): Promise<void> {
    const order = this.order();
    if (!order) return;
    const t = (key: string, params = {}) => this.transloco.translate<string>(key, params);
    const confirmed = await this.dialog.confirm({
      title: t('exemption.usageForm.delete.title', { amountCents: this.storedCents() }),
      text: t('exemption.usageForm.delete.text'),
      confirmLabel: t('exemption.usageForm.delete.action'),
      cancelLabel: t('common.cancel'),
      kind: 'destructive',
    });
    if (!confirmed || this.destroyRef.destroyed || this.busy() || !this.online()) return;
    this.formError.set(null);
    this.sending.set('delete');
    try {
      await this.usages.remove(order, usage.id);
      this.deleted(order, usage);
    } catch (error) {
      if (isGone(error) && this.deleteLost) {
        void this.usages.refresh(order.exemptionYearId);
        return this.deleted(order, usage);
      }
      if (isGone(error)) return this.outcome.gone('exemption.usageForm.gone');
      const { status } = toApiError(error);
      this.deleteLost ||= status === 0 || status >= 500;
      if (!this.outcome.failed(error)) return;
      this.formError.set(sheetError(error));
      this.focusError(this.deleteButton()?.nativeElement);
    } finally {
      this.sending.set(null);
    }
  }

  private deleted(order: ExemptionOrderInfo, usage: ExemptionUsageInfo): void {
    this.undo.offer(order, usage);
    this.outcome.close('deleted');
  }

  private failed(error: unknown): void {
    if (isGone(error)) {
      return this.outcome.gone(
        this.usage ? 'exemption.usageForm.gone' : 'exemption.orderForm.gone',
      );
    }
    if (!this.outcome.failed(error)) return;
    const fields = fieldMessages(error);
    if (fields['id']) this.id = clientId(this.now());
    const errors: Errors = { ...fields };
    if (error instanceof ApiError && hasErrorCode(error, ErrorCode.EXEMPTION_ORDER_EXCEEDED)) {
      // The sum of the API is that of the other usages.
      const { orderCents, usedCents } = error.params;
      errors.amountCents = overFree(Number(orderCents) - Number(usedCents));
      void this.readStored();
    }
    this.refuse(errors);
    if (!errors.amountCents && !errors.usageDate && !errors.note) {
      this.formError.set(fields['id'] ?? sheetError(error));
    }
    this.focusError();
  }

  private refuse(errors: Errors): void {
    this.refused.set({ errors, values: this.values() });
  }
}

const overFree = (freeCents: number): Message =>
  freeCents > 0
    ? { key: 'exemption.usageForm.tooMuch', params: { freeCents } }
    : { key: 'exemption.usageForm.nothingFree', params: {} };
