import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { PnIconButton } from '@manni2805/pane/icon-button';
import { PnSheet } from '@manni2805/pane/sheet';
import { PnTooltip } from '@manni2805/pane/tooltip';
import { Connectivity } from '../../core/network/connectivity';
import { HouseholdFeedback } from '../household/household-feedback';
import { ExportSheet, type ExportSheetData } from './export-sheet';

/**
 * “Export” in the header's `pn-icon-group` of S08 and S04, after the bell: opens B11 with the
 * filters of the page and says in a toast when the file is ready. Pane gives the focus back to it
 * when the sheet closes. Export needs a connection (ADR 0004): offline it is disabled and names the
 * page's offline banner, `offlineHint`.
 */
@Component({
  selector: 'ft-export-button',
  imports: [PnIconButton, PnTooltip, TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ft-export-button' },
  template: `
    <pn-tooltip side="start" [label]="t('common.export')" *transloco="let t">
      <button
        pnIconButton
        variant="plain"
        icon="download"
        aria-haspopup="dialog"
        [label]="t('common.export')"
        [disabled]="!online()"
        [attr.aria-describedby]="online() ? null : offlineHint()"
        (click)="open()"
      ></button>
    </pn-tooltip>
  `,
})
export class ExportButton {
  /** What the sheet exports and how it names it. */
  readonly data = input.required<ExportSheetData>();
  /** The id of the page's text that says it is offline. */
  readonly offlineHint = input<string | null>(null);

  protected readonly online = inject(Connectivity).online;
  private readonly sheet = inject(PnSheet);
  private readonly transloco = inject(TranslocoService);
  private readonly feedback = inject(HouseholdFeedback);

  protected async open(): Promise<void> {
    if (!this.online()) return;
    const done = await this.sheet.open<boolean>(ExportSheet, this.data(), {
      title: this.transloco.translate('export.title'),
    }).closed;
    if (done) this.feedback.done('export.ready');
  }
}
