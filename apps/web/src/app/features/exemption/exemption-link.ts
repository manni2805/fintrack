import { Injectable } from '@angular/core';
import { PageHistory } from '../../core/routing/page-history';

/** The way to the page of an exemption order (S10), and back to where the user came from. */
@Injectable({ providedIn: 'root' })
export class ExemptionLink extends PageHistory {
  /** S10. */
  openOrder(id: string): Promise<void> {
    return this.go(['/exemption/orders', id]);
  }
}
