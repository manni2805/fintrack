import { DestroyRef, effect, inject, signal } from '@angular/core';
import { SessionService } from '../../core/auth/session.service';
import { HouseholdFeedback, isGone } from './household-feedback';

/** A little longer than the exit motion of a Pane sheet. */
export const CLOSED_AFTER_MS = 400;

export interface FormSheetOptions {
  /** Whether the form has sent something that is not answered yet. */
  busy: () => boolean;
  /** The sheet closed after a try that failed: the page may no longer show what is stored. */
  outdated: () => void;
}

/**
 * When the form of a declared `pn-sheet` comes and goes, for the component around it: create it in a
 * field, as it uses `inject()`. The template renders one form for each of `starts()`, so every
 * opening gets a new one, and shows the sheet while `open()`.
 *
 * What is on its way when the sheet closes still ends in a toast: the form stays until then, and
 * opening the sheet meanwhile shows it again.
 */
export class FormSheet<S> {
  private readonly feedback = inject(HouseholdFeedback);
  readonly open = signal(false);
  /** What the form started with; empty without a form. */
  readonly starts = signal<S[]>([]);
  /** A try has failed since the sheet was opened. */
  private hasFailed = false;

  constructor(private readonly options: FormSheetOptions) {
    // The form stays during the exit motion, and as long as something is on its way.
    effect((onCleanup) => {
      if (this.open() || options.busy()) return;
      const timer = setTimeout(() => {
        // Opened again a moment ago, before this effect ran again.
        if (!this.open()) this.starts.set([]);
      }, CLOSED_AFTER_MS);
      onCleanup(() => clearTimeout(timer));
    });
    // The session has ended: nothing that was entered stays (E5).
    const subscription = inject(SessionService).ended.subscribe(() => {
      this.done();
      this.starts.set([]);
    });
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  /** Opens a new form, unless one is still busy: then that one, with `false`. */
  start(start: S): boolean {
    const free = !this.options.busy();
    if (free) {
      this.hasFailed = false;
      this.starts.set([start]);
    }
    this.open.set(true);
    return free;
  }

  /** The user closes the sheet. */
  close(): void {
    this.open.set(false);
    if (this.hasFailed) this.options.outdated();
    this.hasFailed = false;
  }

  /** The form has ended well. */
  done(): void {
    this.hasFailed = false;
    this.open.set(false);
  }

  /**
   * A try failed. The form says why itself, unless the sheet is closed or what it is about is gone
   * (404): then a toast says so, `goneKey` for the latter, and the answer is `true`.
   */
  failed(error: unknown, goneKey: string): boolean {
    this.hasFailed = true;
    const gone = isGone(error);
    if (gone) this.feedback.notice(goneKey);
    else if (!this.open()) void this.feedback.failed(error);
    if (gone || !this.open()) this.close();
    return gone;
  }
}
