import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import {
  ACCOUNT_NAME_MAX_LENGTH,
  ACCOUNT_TYPES,
  type AccountInfo,
  type AccountType,
  BANKS,
  BANK_NAME_MAX_LENGTH,
  ErrorCode,
  isBankKey,
} from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { type PnSelectOption, PnSelect } from '@manni2805/pane/select';
import { PN_SHEET_DATA, PnSheetOffline, PnSheetRef } from '@manni2805/pane/sheet';
import { PnTextField } from '@manni2805/pane/text-field';
import { AmountField } from '../../building-blocks/amount-field/amount-field';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { AccountsService } from '../../core/accounts/accounts.service';
import { ApiError } from '../../core/api/api-error';
import { type Message, fieldMessage, fieldMessages } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { clientId } from '../../core/client-id';
import { CLOCK } from '../../core/clock';
import { FormatService } from '../../core/format/format.service';
import { Connectivity } from '../../core/network/connectivity';
import { LanguageService } from '../../i18n/language.service';
import { isGone, sheetError } from '../household/household-feedback';

export interface AccountSheetData {
  /** The household that gets the new account. */
  householdId: string;
}

/** Values of the bank select next to the keys of the catalogue. */
const NO_BANK = 'none';
const OTHER_BANK = 'other';
/** The fields that can show an error of the API; any other field error goes above the button. */
const FIELDS = ['name', 'type', 'bankKey', 'bankName', 'balanceCents'];

let nextId = 0;

/** Checks a name as the API does: not empty, at most `max` characters after trimming. */
function nameError(name: string, max: number): Message | null {
  if (name === '') return fieldMessage('IS_NOT_EMPTY');
  return [...name].length > max ? fieldMessage('MAX_LENGTH') : null;
}

/**
 * B09 · Add account. The id is made here when the sheet opens, so sending the form again after a
 * lost answer does not create a second account (ADR 0017); after the server has refused the time in
 * it, the next try takes a new one. Closes with the account as the API returned it, or with `gone`
 * when the user can no longer see the accounts (404).
 */
@Component({
  selector: 'ft-account-sheet',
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
      <p class="t-body">{{ t('account.addText') }}</p>
      @let problems = errors();
      <pn-text-field
        name="name"
        autocomplete="off"
        [maxlength]="nameMax"
        [label]="t('account.field.name')"
        [placeholder]="t('account.field.namePlaceholder')"
        [error]="problems['name'] && t(problems['name'].key, problems['name'].params)"
        [(value)]="name"
      />
      <pn-select
        name="type"
        [label]="t('account.field.type')"
        [options]="types()"
        [error]="problems['type'] && t(problems['type'].key, problems['type'].params)"
        [(value)]="type"
      />
      <pn-select
        name="bank"
        [label]="t('account.field.bankOptional')"
        [options]="banks()"
        [error]="problems['bankKey'] && t(problems['bankKey'].key, problems['bankKey'].params)"
        [(value)]="bank"
      />
      @if (bank() === other) {
        <pn-text-field
          name="bankName"
          autocomplete="off"
          [maxlength]="bankNameMax"
          [label]="t('account.field.bankName')"
          [error]="problems['bankName'] && t(problems['bankName'].key, problems['bankName'].params)"
          [(value)]="bankName"
        />
      }
      <ft-amount-field
        signed
        name="balance"
        [label]="t('account.field.balance')"
        [placeholder]="format.amountText(0)"
        [hint]="t('account.field.balanceHint', { zero: format.money(0) })"
        [error]="
          problems['balanceCents'] &&
          t(problems['balanceCents'].key, problems['balanceCents'].params)
        "
        [formControl]="balance"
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
          {{ t('account.add') }}
        </button>
      </div>
    </form>
  `,
})
export class AccountSheet {
  private readonly data = inject(PN_SHEET_DATA) as AccountSheetData;
  private readonly ref = inject(PnSheetRef<AccountInfo | 'gone'>);
  private readonly accounts = inject(AccountsService);
  private readonly transloco = inject(TranslocoService);
  private readonly language = inject(LanguageService);
  private readonly now = inject(CLOCK);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;

  protected readonly offlineId = `ft-account-offline-${++nextId}`;
  protected readonly nameMax = ACCOUNT_NAME_MAX_LENGTH;
  protected readonly bankNameMax = BANK_NAME_MAX_LENGTH;
  protected readonly other = OTHER_BANK;

  private id = clientId(this.now());
  protected readonly name = signal('');
  protected readonly type = signal<string | undefined>('checking');
  protected readonly bank = signal<string | undefined>(NO_BANK);
  protected readonly bankName = signal('');
  protected readonly balance = new FormControl<number | null>(null);

  protected readonly types = computed<PnSelectOption[]>(() =>
    ACCOUNT_TYPES.map((value) => ({ value, label: this.text(`account.type.${value}`) })),
  );
  protected readonly banks = computed<PnSelectOption[]>(() => [
    { value: NO_BANK, label: this.text('account.field.noBank') },
    ...BANKS.map(({ key, name }) => ({ value: key, label: name })),
    { value: OTHER_BANK, label: this.text('account.field.otherBank') },
  ]);

  protected readonly errors = signal<Partial<Record<string, Message>>>({});
  protected readonly formError = signal<Message | null>(null);
  protected readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);

  constructor() {
    const subscription = inject(SessionService).ended.subscribe(() => this.ref.close());
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online()) return;
    this.errors.set({});
    this.formError.set(null);
    this.balance.markAsTouched();
    const name = this.name().trim();
    const bank = this.bank();
    const bankName = bank === OTHER_BANK ? this.bankName().trim() : null;
    const errors = {
      name: nameError(name, this.nameMax) ?? undefined,
      bankName: (bankName !== null && nameError(bankName, this.bankNameMax)) || undefined,
    };
    this.errors.set(errors);
    if (errors.name || errors.bankName || this.balance.invalid) return;
    this.busy.set(true);
    try {
      this.ref.close(
        await this.accounts.create(this.data.householdId, {
          id: this.id,
          name,
          type: this.type() as AccountType,
          bankKey: isBankKey(bank) ? bank : null,
          bankName,
          balanceCents: this.balance.value ?? 0,
        }),
      );
    } catch (error) {
      this.failed(error);
    } finally {
      this.busy.set(false);
    }
  }

  private failed(error: unknown): void {
    if (isGone(error)) return this.ref.close('gone');
    // Probably stored by an earlier try: the list shows it.
    if (error instanceof ApiError && error.code === ErrorCode.ID_CONFLICT) {
      void this.accounts.load();
    }
    const fields = fieldMessages(error);
    if (fields['id']) this.id = clientId(this.now());
    this.errors.set(fields);
    if (!FIELDS.some((field) => fields[field])) {
      this.formError.set(fields['id'] ?? sheetError(error));
    }
  }

  private text(key: string): string {
    this.language.lang();
    return this.transloco.translate(key);
  }
}
