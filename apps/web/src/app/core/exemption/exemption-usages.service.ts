import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  ExemptionOrderInfo,
  ExemptionUsageCreateRequest,
  ExemptionUsageInfo,
  ExemptionUsagePage,
  ExemptionUsageUpdateRequest,
} from '@fintrack/shared';
import { type Observable, Subject, tap } from 'rxjs';
import { type Paging, firstEntries } from '../api/first-entries';
import { HouseholdsService } from '../households/households.service';
import { ExemptionService } from './exemption.service';

/** Which usages of a year to list; without a value all of them. */
export interface UsageFilter {
  orderId?: string[];
  /** `YYYY-MM`. */
  month?: string[];
}

/** An order as far as a change of its usages needs it. */
type UsedOrder = Pick<ExemptionOrderInfo, 'id' | 'exemptionYearId'>;

/**
 * How much of the exemption orders the banks have used (S10, S12, B13, B14). The sums of a year come
 * from the API, so `ExemptionService` reads the year again after every change here.
 */
@Injectable({ providedIn: 'root' })
export class ExemptionUsagesService {
  private readonly http = inject(HttpClient);
  private readonly households = inject(HouseholdsService);
  private readonly exemption = inject(ExemptionService);
  private readonly changedSubject = new Subject<string>();
  /** The id of a year whose usages have changed or may have: an open list of them reads again. */
  readonly changed: Observable<string> = this.changedSubject.asObservable();

  /** S10. The id comes from the address bar, so it must not reach another path. */
  order(id: string): Promise<ExemptionOrderInfo> {
    return this.households.send(
      this.http.get<ExemptionOrderInfo>(`/api/exemption-orders/${encodeURIComponent(id)}`),
    );
  }

  /** One page of the usages of a year, the newest first; `404` for an order the year does not have. */
  list(
    yearId: string,
    filter: UsageFilter,
    { page, pageSize }: Paging,
  ): Promise<ExemptionUsagePage> {
    return this.households.send(
      this.http.get<ExemptionUsagePage>(`/api/exemption-years/${yearId}/usages`, {
        params: { ...filter, page, pageSize },
      }),
    );
  }

  /** The first `count` usages; see `firstEntries()`. */
  first(yearId: string, filter: UsageFilter, count: number): Promise<ExemptionUsagePage> {
    return firstEntries<ExemptionUsageInfo, ExemptionUsagePage>(count, (paging) =>
      this.list(yearId, filter, paging),
    );
  }

  /** One usage as it is stored now. */
  get(id: string): Promise<ExemptionUsageInfo> {
    return this.households.send(this.http.get<ExemptionUsageInfo>(urlOf(id)));
  }

  /** B13. The same body can be sent again after a lost answer (ADR 0017). */
  add(order: UsedOrder, body: ExemptionUsageCreateRequest): Promise<ExemptionUsageInfo> {
    const url = `/api/exemption-orders/${order.id}/usages`;
    return this.change(order, this.http.post<ExemptionUsageInfo>(url, body));
  }

  /** B14: only the fields to change. */
  update(
    order: UsedOrder,
    id: string,
    body: ExemptionUsageUpdateRequest,
  ): Promise<ExemptionUsageInfo> {
    return this.change(order, this.http.patch<ExemptionUsageInfo>(urlOf(id), body));
  }

  /** Deletes a usage; `restore()` can bring it back for 10 minutes. */
  async remove(order: UsedOrder, id: string): Promise<void> {
    await this.change(order, this.http.delete<null>(urlOf(id)));
  }

  /** “Undo”. A usage that is not deleted is answered as it is. */
  restore(order: UsedOrder, id: string): Promise<ExemptionUsageInfo> {
    return this.change(order, this.http.post<ExemptionUsageInfo>(`${urlOf(id)}/restore`, null));
  }

  /** Reads a year and its usages again, e.g. after a lost answer: the change may be stored. */
  async refresh(yearId: string): Promise<void> {
    this.changedSubject.next(yearId);
    await this.exemption.loadYear(yearId);
  }

  private change<T>({ exemptionYearId }: UsedOrder, request: Observable<T>): Promise<T> {
    return this.exemption.changeIn(
      exemptionYearId,
      request.pipe(tap(() => this.changedSubject.next(exemptionYearId))),
    );
  }
}

const urlOf = (id: string) => `/api/exemption-usages/${id}`;
