import { Injectable } from '@angular/core';
import type { ExemptionYearInfo } from '@fintrack/shared';
import { PageHistory } from '../../core/routing/page-history';

/** S09 with a year of a holder. */
export const exemptionUrl = (taxYear: number, holderId: string): string =>
  `/exemption?year=${taxYear}&holder=${encodeURIComponent(holderId)}`;

/** The way to an exemption order (S10) and to the usages of a year (S12), and back to where the user came from. */
@Injectable({ providedIn: 'root' })
export class ExemptionLink extends PageHistory {
  /** S10. */
  openOrder(id: string): Promise<void> {
    return this.go(['/exemption/orders', id]);
  }

  /** S12 for a year of a holder, with all usages or those of one order. */
  openUsages({ taxYear, holder }: ExemptionYearInfo, order?: string): Promise<void> {
    return this.go(['/exemption/usage'], { year: taxYear, holder: holder.id, order });
  }
}
