import { DestroyRef, Injectable, effect, inject, untracked } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { PnToast, type PnToastTone } from '@manni2805/pane/toast';
import { PageFocus } from '../../building-blocks/page-focus/page-focus';
import { ApiError } from '../../core/api/api-error';
import { type Message, errorMessage } from '../../core/api/error-message';
import { SessionService } from '../../core/auth/session.service';
import { HouseholdsService } from '../../core/households/households.service';
import { Connectivity } from '../../core/network/connectivity';
import { HouseholdFeedback, isGone, sheetError } from './household-feedback';

/**
 * How long “Undo” is offered. Pane's 8 seconds are too short for a keyboard or screen reader, which
 * first have to get to the toast at the end of the page, and Pane does not wait for them (candidate).
 */
const OFFERED_MS = 30_000;
/** A reason needs longer to read than “Deposit saved”. */
const REASON_MS = 8_000;

/** A deleted record that can be brought back. */
export interface Undoable {
  householdId: string;
  /** Brings it back and answers what to say then. It can be sent again after a lost answer. */
  restore: () => Promise<Message>;
  /** The text for a record that is gone for good. */
  goneKey: string;
  /** Why it cannot be brought back, where the text of the API does not fit the record. */
  refused?: (error: ApiError) => Message | null;
}

/**
 * “Undo” in the toast after a delete. The user may be on another page by then, so this does not belong
 * to one.
 *
 * It is gone with the session and with a switch of the household, and an answer that comes after
 * that says nothing.
 */
@Injectable({ providedIn: 'root' })
export class UndoToast {
  private readonly households = inject(HouseholdsService);
  private readonly feedback = inject(HouseholdFeedback);
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);
  private readonly focus = inject(PageFocus);
  private readonly online = inject(Connectivity).online;
  /** The number of the toast with “Undo”, and of the undo that is on its way. */
  private offered: number | null = null;

  constructor() {
    const subscription = inject(SessionService).ended.subscribe(() => this.withdraw());
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
    let household = this.households.activeId();
    effect(() => {
      const active = this.households.activeId();
      if (active !== household) untracked(() => this.withdraw());
      household = active;
    });
  }

  /**
   * Says `message` with “Undo”; without it when the user has left the household meanwhile, and
   * nothing at all after a sign-out.
   */
  offer(record: Undoable, message: string, tone: PnToastTone = 'success'): void {
    const active = this.households.activeId();
    if (active === null) return;
    if (active !== record.householdId) {
      this.toast.show(message, { tone });
      return;
    }
    const id = this.toast.show(message, {
      tone,
      duration: OFFERED_MS,
      action: {
        label: this.transloco.translate('common.undo'),
        onClick: () => void this.undo(record, id),
      },
    });
    this.offered = id;
  }

  private withdraw(): void {
    if (this.offered !== null && this.toast.current()?.id === this.offered) this.toast.dismiss();
    this.offered = null;
  }

  private async undo(record: Undoable, id: number): Promise<void> {
    if (this.offered !== id) return;
    // The button that had the focus is gone with the toast.
    this.focus.keep();
    if (!this.online()) {
      return this.offer(record, this.transloco.translate('offline.sheetHint'), 'warning');
    }
    try {
      const { key, params } = await record.restore();
      if (this.offered === id) this.feedback.done(key, params);
    } catch (error) {
      if (this.offered === id) this.failed(record, error);
    }
  }

  private failed(record: Undoable, error: unknown): void {
    if (isGone(error)) return this.feedback.notice(record.goneKey);
    const text = ({ key, params }: Message) => this.transloco.translate<string>(key, params);
    if (error instanceof ApiError && (error.status === 409 || error.status === 403)) {
      const reason = record.refused?.(error) ?? sheetError(error);
      this.toast.show(text(reason), { tone: 'danger', duration: REASON_MS });
      return;
    }
    // Only now, or it may even have worked: sending it again does no harm (ADR 0017).
    this.offer(record, text(errorMessage(error)), 'warning');
  }
}
