import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  ElementRef,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnBanner } from '@manni2805/pane/banner';
import { PnButton } from '@manni2805/pane/button';
import { PnCard } from '@manni2805/pane/card';
import { CopyText } from './copy-text';
import { focusStep } from './focus-step';

const FILE_NAME = 'fintrack-recovery-codes.txt';
const REVOKE_AFTER_MS = 10_000;

/**
 * The recovery codes, shown once (A07, B29, B30): the list on a card, "Copy", "Download" (a text file made in
 * the browser) and the note where to keep them. Only "I have saved the codes" ends the step; the
 * parent asks with `LeaveCodes` when the user leaves another way, and reloading or closing the tab
 * shows the browser's own question. The codes are only an input of this step and gone with it.
 */
@Component({
  selector: 'ft-mfa-recovery-codes-step',
  imports: [PnBanner, PnButton, PnCard, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:beforeunload)': '$event.preventDefault()' },
  template: `
    <div class="ft-form" *transloco="let t">
      <p
        #heading
        class="t-headline ft-focus-target"
        role="heading"
        tabindex="-1"
        [attr.aria-level]="level()"
      >
        {{ t('mfa.recovery.title') }}
      </p>
      <pn-banner tone="warning">{{ t('mfa.recovery.keep') }}</pn-banner>
      <pn-card>
        <ul class="t-footnote ft-mfa-codes">
          @for (code of codes(); track code) {
            <li>{{ code }}</li>
          }
        </ul>
      </pn-card>
      <p class="t-footnote ft-muted">{{ t('mfa.recovery.once') }}</p>
      <div class="ft-mfa-codes-actions">
        <button pnButton variant="tinted" icon="copy" block type="button" (click)="copy()">
          {{ t('mfa.recovery.copy') }}
        </button>
        <button pnButton variant="tinted" icon="download" block type="button" (click)="download()">
          {{ t('mfa.recovery.download') }}
        </button>
      </div>
      <div class="pn-sheet-actions">
        <ng-content />
        <button
          pnButton
          variant="filled"
          size="lg"
          block
          type="button"
          [loading]="busy()"
          [disabled]="busy()"
          (click)="saved.emit()"
        >
          {{ t('mfa.recovery.saved') }}
        </button>
      </div>
    </div>
  `,
})
export class MfaRecoveryCodesStep {
  readonly codes = input.required<readonly string[]>();
  /** Heading level: 3 below the title of a sheet, 2 on a page. */
  readonly level = input(3);
  /** The parent still works on leaving the step. */
  readonly busy = input(false);
  /** "I have saved the codes". */
  readonly saved = output();

  private readonly copyText = inject(CopyText);
  private readonly transloco = inject(TranslocoService);
  private readonly document = inject(DOCUMENT);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  constructor() {
    focusStep(() => this.heading()?.nativeElement);
  }

  protected copy(): Promise<void> {
    return this.copyText.copy(this.codes().join('\n'), 'mfa.recovery.copied');
  }

  protected download(): void {
    const title = this.transloco.translate<string>('mfa.recovery.fileTitle');
    const text = [title, '', ...this.codes(), ''].join('\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const link = this.document.createElement('a');
    link.href = url;
    link.download = FILE_NAME;
    link.click();
    // Once the browser took the file, the codes must not stay in memory under this address.
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
  }
}
