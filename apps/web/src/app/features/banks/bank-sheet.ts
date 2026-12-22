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
import {
  BANK_LOGO_MAX_MEGABYTES,
  BANK_LOGO_TYPES,
  type BankKey,
  ErrorCode,
  bankByKey,
} from '@fintrack/shared';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnAvatar } from '@manni2805/pane/avatar';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnDialog } from '@manni2805/pane/dialog';
import { PnList } from '@manni2805/pane/list';
import { PnListRow } from '@manni2805/pane/list-row';
import { PN_SHEET_DATA, PnSheetOffline } from '@manni2805/pane/sheet';
import { errorFocus } from '../../building-blocks/error-focus/error-focus';
import { LOADING_DELAY, delayedLoading } from '../../building-blocks/loading-delay/loading-delay';
import type { Message } from '../../core/api/error-message';
import { BanksService } from '../../core/banks/banks.service';
import { Connectivity } from '../../core/network/connectivity';
import { SheetOutcome } from '../exemption/sheet-outcome';
import { HouseholdFeedback, isGone, sheetError } from '../household/household-feedback';

export interface BankSheetData {
  householdId: string;
  bankKey: BankKey;
}

let nextId = 0;

/**
 * B27 · Bank logo, for users who may change it: the logo or the initials, and upload, replace and
 * remove. The sheet stays open after a change, so that the user sees what FinTrack has made of the
 * file; before that nothing of it is shown, because only the server checks it (ADR 0029).
 *
 * A change that is on its way when the sheet closes is still finished and ends in a toast.
 */
@Component({
  selector: 'ft-bank-sheet',
  imports: [PnAvatar, PnBanner, PnButton, PnList, PnListRow, PnSheetOffline, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ft-form" *transloco="let t">
      <pn-avatar
        class="ft-bank-sheet-logo"
        shape="square"
        size="lg"
        [name]="bank"
        [src]="banks.logoOf(data.bankKey)"
      />
      <pn-list>
        <pn-list-row [title]="t('banks.source')">
          <span pnValue>{{ t(own() ? 'banks.ownLogo' : 'banks.initials') }}</span>
        </pn-list-row>
      </pn-list>
      <p class="t-footnote ft-muted">{{ t('banks.formats', { maxMegabytes }) }}</p>
      <p class="t-footnote ft-muted">{{ t('banks.trademark') }}</p>
      <!-- Pane has no file field: the button opens the picker of the device. -->
      <input #picker type="file" hidden [accept]="types" (change)="picked(picker)" />
      <div class="pn-sheet-actions">
        @if (!online()) {
          <p pnSheetOffline [id]="offlineId">{{ t('offline.sheetHint') }}</p>
        }
        @if (error(); as failure) {
          <pn-banner tone="danger" [title]="t('error.notSaved.title')">
            {{ t(failure.key, failure.params) }}
          </pn-banner>
        }
        <button
          #uploadButton
          pnButton
          type="button"
          variant="filled"
          size="lg"
          block
          [loading]="showUploading()"
          [disabled]="sending() !== null || !online()"
          [attr.aria-describedby]="online() ? null : offlineId"
          (click)="picker.click()"
        >
          {{ t(own() ? 'banks.replace' : 'banks.upload') }}
        </button>
        @if (own()) {
          <button
            #removeButton
            pnButton
            type="button"
            variant="destructive"
            size="lg"
            block
            aria-haspopup="dialog"
            [loading]="showRemoving()"
            [disabled]="sending() !== null || !online()"
            [attr.aria-describedby]="online() ? null : offlineId"
            (click)="remove()"
          >
            {{ t('banks.remove.action') }}
          </button>
        }
      </div>
    </div>
  `,
})
export class BankSheet {
  protected readonly data = inject(PN_SHEET_DATA) as BankSheetData;
  protected readonly banks = inject(BanksService);
  private readonly dialog = inject(PnDialog);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly online = inject(Connectivity).online;
  // BanksService itself reads the banks again when it is not known what is stored.
  private readonly outcome = new SheetOutcome<void>(this.data.householdId, () => Promise.resolve());

  protected readonly offlineId = `ft-bank-offline-${++nextId}`;
  protected readonly bank = bankByKey(this.data.bankKey)?.name ?? '';
  protected readonly types = BANK_LOGO_TYPES.join(',');
  protected readonly maxMegabytes = BANK_LOGO_MAX_MEGABYTES;

  protected readonly own = computed(() => this.banks.versionOf(this.data.bankKey) !== null);
  protected readonly error = signal<Message | null>(null);
  protected readonly sending = signal<'upload' | 'removal' | null>(null);
  protected readonly showUploading = delayedLoading(
    computed(() => this.sending() === 'upload'),
    LOADING_DELAY.button,
  );
  protected readonly showRemoving = delayedLoading(
    computed(() => this.sending() === 'removal'),
    LOADING_DELAY.button,
  );
  private readonly uploadButton = viewChild.required('uploadButton', {
    read: ElementRef<HTMLElement>,
  });
  private readonly removeButton = viewChild('removeButton', { read: ElementRef<HTMLElement> });
  private readonly focus = errorFocus();

  protected async picked(picker: HTMLInputElement): Promise<void> {
    const file = picker.files?.[0];
    // So that the same file can be chosen again.
    picker.value = '';
    if (!file || !this.ready()) return;
    if (file.size > BANK_LOGO_MAX_MEGABYTES * 1024 * 1024) {
      this.error.set({
        key: `errors.code.${ErrorCode.IMAGE_TOO_LARGE}`,
        params: { maxMegabytes: BANK_LOGO_MAX_MEGABYTES },
      });
      return this.focus(this.uploadButton().nativeElement);
    }
    const { householdId, bankKey } = this.data;
    await this.send('upload', this.banks.upload(householdId, bankKey, file), 'banks.uploaded');
  }

  /** Asks first: the file is not kept, so FinTrack cannot bring the logo back. */
  protected async remove(): Promise<void> {
    const t = (key: string) => this.transloco.translate<string>(key, { bank: this.bank });
    const confirmed = await this.dialog.confirm({
      title: t('banks.remove.title'),
      text: t('banks.remove.text'),
      confirmLabel: t('banks.remove.action'),
      cancelLabel: t('common.cancel'),
      kind: 'destructive',
    });
    if (!confirmed || !this.ready()) return;
    const { householdId, bankKey } = this.data;
    await this.send('removal', this.banks.remove(householdId, bankKey), 'banks.remove.done');
  }

  /** The picker and the dialog take their time: the sheet may be closed or offline by then. */
  private ready(): boolean {
    return !this.destroyRef.destroyed && this.sending() === null && this.online();
  }

  private async send(what: 'upload' | 'removal', change: Promise<void>, done: string) {
    this.error.set(null);
    this.sending.set(what);
    let button = this.uploadButton().nativeElement;
    try {
      await change;
      this.feedback.done(done, { bank: this.bank });
    } catch (error) {
      if (isGone(error)) return this.outcome.gone('household.gone');
      if (!this.outcome.failed(error)) return;
      this.error.set(sheetError(error));
      if (what === 'removal') button = this.removeButton()?.nativeElement ?? button;
    } finally {
      this.sending.set(null);
    }
    this.focus(button);
  }
}
