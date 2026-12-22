import { effect, inject, untracked } from '@angular/core';
import { PnSheetRef } from '@manni2805/pane/sheet';
import { ApiError } from '../../core/api/api-error';
import { HouseholdsService } from '../../core/households/households.service';
import { HouseholdFeedback } from '../household/household-feedback';

/**
 * How a sheet that writes ends (the tax exemption, B12 and B15, and the view of the overview, B23),
 * for a component opened with `PnSheet.open()`: create it in a field, as it uses `inject()`.
 *
 * What is on its way when the user closes the sheet still ends in a toast. `reload` reads what the
 * sheet is about: at once when the API refused a change, because something else has changed, and after
 * closing when an answer got lost, because the change may be stored. The sheet closes when the
 * session ends or another household becomes the active one.
 */
export class SheetOutcome<R> {
  private readonly ref = inject(PnSheetRef<R>);
  private readonly feedback = inject(HouseholdFeedback);
  private open = true;
  /** The answer to the last try got lost. */
  private unsure = false;

  constructor(
    householdId: string,
    private readonly reload: () => Promise<void>,
  ) {
    const households = inject(HouseholdsService);
    effect(() => {
      if (households.activeId() !== householdId) untracked(() => this.ref.close());
    });
    void this.ref.closed.then(() => {
      this.open = false;
      if (this.unsure) void this.reload();
    });
  }

  /** Closes the sheet with its result and says so. */
  done(result: R, key: string, params?: Record<string, unknown>): void {
    this.feedback.done(key, params);
    this.close(result);
  }

  /** Closes the sheet with its result; the caller says what was done. */
  close(result: R): void {
    this.unsure = false;
    this.ref.close(result);
  }

  /** Closes the sheet because what it is about no longer exists. */
  gone(key: string): void {
    this.unsure = false;
    this.feedback.notice(key);
    void this.reload();
    this.ref.close();
  }

  /** A try failed: `true` if the sheet is open and has to say why; else a toast has said it. */
  failed(error: unknown): boolean {
    const status = error instanceof ApiError ? error.status : 0;
    this.unsure = status === 0 || status >= 500;
    if (!this.open || status === 409 || status === 422) void this.reload();
    if (!this.open) void this.feedback.failed(error);
    return this.open;
  }
}
