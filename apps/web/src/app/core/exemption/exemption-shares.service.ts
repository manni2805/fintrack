import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { ExemptionHolderInfo, ExemptionShareInfo, HouseholdDetail } from '@fintrack/shared';
import { firstValueFrom } from 'rxjs';
import { visibleOrNull } from '../households/household-list';
import { HouseholdsService } from '../households/households.service';

/**
 * In which shared households a holder of the user's private household can be seen (B33, B15; ADR 0011).
 * Only the managing user asks: the API answers 404 to everybody else.
 */
@Injectable({ providedIn: 'root' })
export class ExemptionSharesService {
  private readonly http = inject(HttpClient);
  private readonly households = inject(HouseholdsService);

  /** All holders of the private household, also those without a year. */
  holders(householdId: string): Promise<ExemptionHolderInfo[]> {
    const url = `/api/households/${householdId}/exemption-holders`;
    return this.households.send(this.http.get<ExemptionHolderInfo[]>(url));
  }

  /** The ids of the households the holder is shared into and the user is a member of. */
  async list(holderId: string): Promise<string[]> {
    const shares = await this.households.send(
      this.http.get<ExemptionShareInfo[]>(`/api/exemption-holders/${holderId}/shares`),
    );
    return shares.map(({ householdId }) => householdId);
  }

  /** Shares the holder into a household, or takes the share back; either can be sent again. */
  async set(holderId: string, householdId: string, shared: boolean): Promise<void> {
    const url = `/api/exemption-holders/${holderId}/shares/${householdId}`;
    await this.households.send(
      shared ? this.http.put<null>(url, null) : this.http.delete<null>(url),
    );
  }

  /**
   * The shared households of the user as they are now. Each is read alone: the list of households does
   * not say whether the tax exemption is switched on.
   */
  async targets(): Promise<HouseholdDetail[]> {
    await this.households.load();
    const shared = this.households.households().filter(({ isPrivate }) => !isPrivate);
    const details = await Promise.all(
      shared.map(({ id }) =>
        // Left or dissolved since the list was read.
        visibleOrNull(firstValueFrom(this.http.get<HouseholdDetail>(`/api/households/${id}`))),
      ),
    );
    return details.filter((detail) => detail !== null);
  }
}
