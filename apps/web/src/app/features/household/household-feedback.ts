import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { PnToast } from '@manni2805/pane/toast';
import { ApiError } from '../../core/api/api-error';
import { type Message, errorMessage } from '../../core/api/error-message';
import { HouseholdsService } from '../../core/households/households.service';

/** `404`: the household is gone, or the user is no longer a member of it (ADR 0011). */
export const isGone = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 404;

/**
 * Nothing to tell: the interceptor cancelled the request because the session ended here (a `401`
 * without a code), or a list was dropped for the same reason and has no error (`null`).
 */
const isOver = (error: unknown): boolean =>
  error === null || (error instanceof ApiError && error.status === 401 && error.code === null);

/** The text above the buttons of a household sheet: `403` gets the household text (states.md). */
export const sheetError = (error: unknown): Message =>
  error instanceof ApiError && error.status === 403
    ? { key: 'error.forbidden', params: {} }
    : errorMessage(error);

/**
 * The text above the buttons of B20 and B21 when an invitation was created or renewed: `503` means
 * the e-mail could not be sent and nothing was changed; other errors as `sheetError`.
 */
export const invitationError = (error: unknown): Message =>
  error instanceof ApiError && error.status === 503
    ? { key: 'household.invite.sendFailed', params: {} }
    : sheetError(error);

/**
 * Feedback of the household screens (states.md, ADR 0017). A `404` means the household is gone or
 * the user was removed: say so and read the households again, so the app shows the active one the
 * server falls back to. A `403` gets the household text, an action outside a sheet that never
 * reached the server the offline sentence; anything else its error text. A request that was
 * cancelled because the session ended here says nothing: the user is on another page by then.
 */
@Injectable({ providedIn: 'root' })
export class HouseholdFeedback {
  private readonly households = inject(HouseholdsService);
  private readonly toast = inject(PnToast);
  private readonly transloco = inject(TranslocoService);

  /** The household is no longer there for the user: toast, then the households again. */
  async gone(): Promise<void> {
    this.toast.show(this.transloco.translate('household.gone'), { tone: 'warning' });
    await this.households.refreshAfterRefusal();
  }

  /** A failed action outside a sheet (menu item, switch). */
  async failed(error: unknown): Promise<void> {
    if (isOver(error)) return;
    if (isGone(error)) return this.gone();
    const t = (key: string, params?: Record<string, unknown>) =>
      this.transloco.translate(key, params);
    if (error instanceof ApiError && error.status === 0) {
      this.toast.show(t('offline.sheetHint'), { tone: 'warning' });
    } else if (error instanceof ApiError && error.status === 403) {
      this.toast.show(t('error.forbidden'), { tone: 'danger' });
    } else {
      const message = errorMessage(error);
      this.toast.show(t(message.key, message.params), { tone: 'danger' });
    }
  }

  /** Offline an action outside a sheet is not sent at all (ADR 0014). */
  offline(): void {
    this.toast.show(this.transloco.translate('offline.sheetHint'), { tone: 'warning' });
  }

  /** Something changed meanwhile (e.g. a member or invitation is gone): a warning toast. */
  notice(key: string, params?: Record<string, unknown>): void {
    this.toast.show(this.transloco.translate(key, params), { tone: 'warning' });
  }

  /** Success: a short toast. */
  done(key: string, params?: Record<string, unknown>): void {
    this.toast.show(this.transloco.translate(key, params), { tone: 'success' });
  }
}
