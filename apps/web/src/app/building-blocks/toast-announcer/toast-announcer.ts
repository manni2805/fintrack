import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { PnToast } from '@manni2805/pane/toast';

/** Time between emptying the region and the new text, so that screen readers notice a change. */
const ANNOUNCE_DELAY_MS = 100;

/**
 * The text of the current toast, for a live region that is in the page from the start
 * (`app.html`). Pane puts a toast into the page together with its `role="status"`, and a live region
 * that appears with its text is often not announced.
 *
 * A `danger` toast is an alert, which is announced when it appears, so it is left to Pane.
 */
@Component({
  selector: 'ft-toast-announcer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '{{ text() }}',
})
export class ToastAnnouncer {
  private readonly toast = inject(PnToast);
  protected readonly text = signal('');

  constructor() {
    effect((onCleanup) => {
      const current = this.toast.current();
      this.text.set('');
      if (!current || current.tone === 'danger') return;
      const timer = setTimeout(() => this.text.set(current.message), ANNOUNCE_DELAY_MS);
      onCleanup(() => clearTimeout(timer));
    });
  }
}
