import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { PnToast } from '@manni2805/pane/toast';

/** "Copy" of a key, codes or a link: a toast says whether it worked, never what it was. */
@Injectable({ providedIn: 'root' })
export class CopyText {
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);

  async copy(text: string, copiedKey: string, failedKey = 'mfa.copyFailed'): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.toast.show(this.transloco.translate(copiedKey), { tone: 'success' });
    } catch {
      // No clipboard (e.g. not allowed): the text stays on screen to be copied by hand.
      this.toast.show(this.transloco.translate(failedKey), { tone: 'warning' });
    }
  }
}
