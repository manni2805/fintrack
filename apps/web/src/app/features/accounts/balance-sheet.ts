import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import type { AccountInfo } from '@fintrack/shared';
import { TranslocoDirective } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PN_SHEET_DATA, PnSheetOffline, PnSheetRef } from '@manni2805/pane/sheet';
import { AmountField } from '../../building-blocks/amount-field/amount-field';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import { AccountsService } from '../../core/accounts/accounts.service';
import { type Message, fieldMessages } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { FormatService } from '../../core/format/format.service';
import { Connectivity } from '../../core/network/connectivity';
import { isGone, sheetError } from '../household/household-feedback';

export interface BalanceSheetData {
  account: AccountInfo;
}

let nextId = 0;

/**
 * B10 · Change balance: one amount, also negative (an overdrawn account). Saving the same amount
 * counts as checked, so it is sent as well. Closes with the account as the API returned it, or with
 * `gone` when it no longer exists for the user (404).
 */
@Component({
  selector: 'ft-balance-sheet',
  imports: [
    AmountField,
    PnBanner,
    PnButton,
    PnSheetOffline,
    ReactiveFormsModule,
    TranslocoDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="ft-form" novalidate (submit)="save($event)" *transloco="let t">
      <p class="ft-balance-now t-body">
        {{
          t('account.currently', { amount: format.money(account.balanceCents), name: account.name })
        }}
      </p>
      @let amountError = fieldError();
      <ft-amount-field
        signed
        [overdrawn]="account.balanceCents < 0"
        name="balance"
        [label]="t('account.newBalance')"
        [placeholder]="format.amountText(0)"
        [hint]="t('account.newBalanceHint', { zero: format.money(0) })"
        [error]="amountError ? t(amountError.key, amountError.params) : undefined"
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
          {{ t('account.saveBalance') }}
        </button>
      </div>
    </form>
  `,
})
export class BalanceSheet {
  protected readonly account = (inject(PN_SHEET_DATA) as BalanceSheetData).account;
  private readonly ref = inject(PnSheetRef<AccountInfo | 'gone'>);
  private readonly accounts = inject(AccountsService);
  protected readonly format = inject(FormatService);
  protected readonly online = inject(Connectivity).online;
  protected readonly offlineId = `ft-balance-offline-${++nextId}`;

  protected readonly balance = new FormControl<number | null>(null, Validators.required);
  protected readonly fieldError = signal<Message | undefined>(undefined);
  protected readonly formError = signal<Message | null>(null);
  protected readonly busy = signal(false);
  protected readonly showBusy = delayedLoading(this.busy, LOADING_DELAY.button);
  private readonly focusError = errorFocus();

  constructor() {
    const subscription = inject(SessionService).ended.subscribe(() => this.ref.close());
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.online()) return;
    this.fieldError.set(undefined);
    this.formError.set(null);
    this.balance.markAsTouched();
    const cents = this.balance.value;
    if (cents === null || this.balance.invalid) return this.focusError();
    this.busy.set(true);
    try {
      this.ref.close(await this.accounts.setBalance(this.account.id, cents));
    } catch (error) {
      if (isGone(error)) return this.ref.close('gone');
      const message = fieldMessages(error)['balanceCents'];
      if (message) this.fieldError.set(message);
      else this.formError.set(sheetError(error));
      this.focusError();
    } finally {
      this.busy.set(false);
    }
  }
}
