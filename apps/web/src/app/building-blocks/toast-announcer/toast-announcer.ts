import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { PnToast, type PnToastEntry } from '@manni2805/pane/toast';

/** Time between emptying the region and the new text, so that screen readers notice a change. */
const ANNOUNCE_DELAY_MS = 100;

/**
 * The text of the current toast, for a live region that is in the page from the start
 * (`app.html`). Pane puts a toast into the page together with its `role="status"`, and a live region
 * that appears with its text is often not announced.
 *
 * A `danger` toast is an alert, which is announced when it appears, so it is left to Pane.
 *
 * The toast stands at the end of the document, out of the way of the Tab key, so the text also says
 * that it has an action and where to find it.
 */
@Component({
  selector: 'ft-toast-announcer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '{{ text() }}',
})
export class ToastAnnouncer {
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);
  protected readonly text = signal('');

  constructor() {
    effect((onCleanup) => {
      const current = this.toast.current();
      this.text.set('');
      if (!current || current.tone === 'danger') return;
      const timer = setTimeout(() => this.text.set(this.spoken(current)), ANNOUNCE_DELAY_MS);
      onCleanup(() => clearTimeout(timer));
    });
  }

  private spoken({ message, action }: PnToastEntry): string {
    if (!action) return message;
    return this.transloco.translate('app.toastAction', {
      message: message.replace(/\.$/, ''),
      action: action.label,
    });
  }
}
