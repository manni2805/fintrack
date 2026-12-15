import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { PnDialog } from '@manni2805/pane/dialog';

/** Asks before recovery codes that nobody said to have saved disappear for good. */
@Injectable({ providedIn: 'root' })
export class LeaveCodes {
  private readonly dialog = inject(PnDialog);
  private readonly transloco = inject(TranslocoService);
  private asking: Promise<boolean> | null = null;

  /** `true`: leave without the codes. A second request while the dialog is open gets its answer. */
  confirm(): Promise<boolean> {
    const t = (key: string) => this.transloco.translate<string>(`mfa.recovery.${key}`);
    this.asking ??= this.dialog
      .confirm({
        title: t('leaveTitle'),
        text: t('leaveText'),
        confirmLabel: t('leave'),
        cancelLabel: t('stay'),
        kind: 'destructive',
      })
      .finally(() => (this.asking = null));
    return this.asking;
  }
}
