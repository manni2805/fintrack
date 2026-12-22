import { Injectable, inject } from '@angular/core';
import { ErrorCode, type ExemptionOrderInfo, type ExemptionUsageInfo } from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { hasErrorCode, toApiError } from '../../core/api/api-error';
import type { Message } from '../../core/api/error-message';
import { ExemptionUsagesService } from '../../core/exemption/exemption-usages.service';
import { UndoToast } from '../household/undo-toast';

/** “Undo” in the toast after a usage was deleted (B14). */
@Injectable({ providedIn: 'root' })
export class UsageUndo {
  private readonly usages = inject(ExemptionUsagesService);
  private readonly toast = inject(UndoToast);
  private readonly transloco = inject(TranslocoService);

  offer(order: ExemptionOrderInfo, usage: ExemptionUsageInfo): void {
    this.toast.offer(
      {
        householdId: usage.householdId,
        restore: () => this.restore(order, usage),
        goneKey: 'exemption.usageForm.gone',
        // The general text speaks of a savings goal.
        refused: (error) =>
          hasErrorCode(error, ErrorCode.RESTORE_NOT_POSSIBLE)
            ? { key: 'exemption.usageForm.delete.final', params: {} }
            : null,
      },
      this.transloco.translate('exemption.usageForm.delete.done'),
    );
  }

  private async restore(order: ExemptionOrderInfo, usage: ExemptionUsageInfo): Promise<Message> {
    try {
      await this.usages.restore(order, usage.id);
    } catch (error) {
      // The order has changed or is gone: the open page may not know that yet.
      const { status } = toApiError(error);
      if (status === 404 || status === 409) void this.usages.refresh(order.exemptionYearId);
      throw error;
    }
    return { key: 'exemption.usageForm.restored', params: {} };
  }
}
