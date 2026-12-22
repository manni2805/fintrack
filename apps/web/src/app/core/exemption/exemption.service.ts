import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import type {
  BankKey,
  ExemptionAllowanceInfo,
  ExemptionBanksResponse,
  ExemptionOrderCreateRequest,
  ExemptionOrderInfo,
  ExemptionOrderUpdateRequest,
  ExemptionYearCreateRequest,
  ExemptionYearDetail,
  ExemptionYearInfo,
  ExemptionYearUpdateRequest,
  PersonCreateRequest,
  PersonInfo,
  PersonUpdateRequest,
} from '@fintrack/shared';
import { ErrorCode } from '@fintrack/shared/error-code';
import { type Observable, catchError, firstValueFrom, of, throwError } from 'rxjs';
import { type ApiError, SessionOverError, hasErrorCode, toApiError } from '../api/api-error';
import { SessionService } from '../auth/session.service';
import { type HouseholdRecord, HouseholdList, visibleOrNull } from '../households/household-list';
import { HouseholdsService } from '../households/households.service';

/** The refusals of a new year that may be there already, e.g. after an answer that got lost. */
const YEAR_MAY_EXIST = [ErrorCode.EXEMPTION_YEAR_EXISTS, ErrorCode.ID_CONFLICT];

/** A year as the list has it: without its orders. */
function summaryOf(year: ExemptionYearDetail): ExemptionYearInfo {
  const summary: ExemptionYearInfo & { orders?: unknown } = { ...year };
  delete summary.orders;
  return summary;
}

/** A year with its orders, and the household it was read in: the active one at that time. */
interface OpenedYear {
  year: ExemptionYearDetail;
  readIn: string;
}

/**
 * The tax exemption in the active household (S09, B32; ADR 0002, ADR 0027): the persons and the
 * exemption years with their holders. Reading never writes: a holder and a year exist only once
 * the user has made one, so a person without a year is known from the persons alone. Every change goes
 * through here, so the list and the opened year follow at once.
 *
 * The user's own is in the private household, and only there it can be changed (`canChange`). A shared
 * household has the years of the holders shared into it, the user's own included, only to look at.
 * Their `householdId` is that of the household they are kept in, which is not the active one.
 */
@Injectable({ providedIn: 'root' })
export class ExemptionService {
  private readonly http = inject(HttpClient);
  private readonly households = inject(HouseholdsService);
  private readonly personRecords = new HouseholdList<PersonInfo>({
    path: 'persons',
    right: 'exemption.write',
  });
  private readonly yearRecords = new HouseholdList<ExemptionYearInfo>({
    path: 'exemption-years',
    right: 'exemption.read',
  });
  /** The years that were opened, with their orders. */
  private readonly details = signal<ReadonlyMap<string, OpenedYear>>(new Map());
  /** Why a year could not be read the last time. */
  private readonly failures = signal<ReadonlyMap<string, ApiError>>(new Map());
  /** Counts the changes made here, to notice a year that was read before one of them. */
  private writes = 0;
  private readonly allowanceRows = signal<ExemptionAllowanceInfo[] | null>(null);

  /** Whether the active household has the area. */
  readonly available = this.yearRecords.allowed;
  /**
   * Whether the user may change what the active household shows. The pages ask only this: everything
   * the private household has is the user's own, and in a shared one the API answers 404 to a change.
   */
  readonly canChange = this.personRecords.allowed;
  /**
   * Everybody whose tax exemption the user keeps, the user first; `null` until they are known, and in
   * a shared household.
   */
  readonly persons = this.personRecords.list;
  /** The years of all holders by tax year; `null` until they are known. */
  readonly years = this.yearRecords.list;
  /** Why one of the lists is missing or not up to date. */
  readonly error = computed(
    () => (this.canChange() ? this.personRecords.error() : null) ?? this.yearRecords.error(),
  );
  /** The allowance of every tax year; `null` until it is known. */
  readonly allowances = this.allowanceRows.asReadonly();

  constructor() {
    const subscription = inject(SessionService).ended.subscribe(() => {
      this.details.set(new Map());
      this.failures.set(new Map());
    });
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  /** Reads the persons and the years; a failure is in `error`. */
  async load(): Promise<void> {
    await Promise.all([this.personRecords.load(), this.yearRecords.load()]);
  }

  /** The same after a refusal or a lost answer: what the app knows may be out of date. */
  async refresh(): Promise<void> {
    await Promise.all([this.personRecords.reload(), this.yearRecords.reload()]);
  }

  /** A year with its orders as it was read last; `null` if it was not, or in another household. */
  year(id: string): ExemptionYearDetail | null {
    const opened = this.details().get(id);
    return opened?.readIn === this.households.activeId() ? opened.year : null;
  }

  /** Why the year could not be read the last time; `null` if it was. */
  yearError(id: string): ApiError | null {
    return this.failures().get(id) ?? null;
  }

  /** Reads a year with its orders for `year()`; a failure is in `yearError()`. */
  async loadYear(id: string): Promise<void> {
    const readIn = this.households.activeId();
    if (readIn === null || !this.available()) return;
    this.fail(id, null);
    if (!this.canChange() && !this.years()) {
      // Only its list says whether a year is shared into the household.
      await this.load();
      const error = this.error();
      if (!this.years() && error) return this.fail(id, error);
    }
    try {
      let year: ExemptionYearDetail;
      let writes: number;
      do {
        writes = this.writes;
        year = await this.households.send(
          this.http.get<ExemptionYearDetail>(`/api/exemption-years/${id}`),
        );
      } while (writes !== this.writes);
      this.keep(year, readIn);
    } catch (thrown) {
      const error = toApiError(thrown);
      if (error instanceof SessionOverError) return;
      this.fail(id, error);
      if (error.status !== 404) return;
      // Deleted or no longer shared: nothing of it stays, and the list no longer has it.
      this.details.update((known) => new Map([...known].filter(([one]) => one !== id)));
      await this.refresh();
    }
  }

  /**
   * The household in which the app shows a year, for a link to it: the active one if it has the year,
   * the private one for the user's own, else a shared one where somebody shares it; `null` without.
   */
  async householdShowing({ id, householdId }: HouseholdRecord): Promise<string | null> {
    const active = this.households.activeId();
    if (householdId === active) return active;
    // The private household has only the user's own.
    if (!this.canChange()) {
      await this.load();
      const error = this.error();
      if (!this.years() && error && error.status !== 404) throw error;
      if (this.years()?.some((year) => year.id === id)) return active;
    }
    const households = this.households.households();
    if (households.some((household) => household.id === householdId)) return householdId;
    for (const household of households) {
      if (household.isPrivate || household.id === active) continue;
      // Not `send()`: a household that hides the tax exemption is no reason to read the rights again.
      const url = `/api/households/${household.id}/exemption-years`;
      const years = await visibleOrNull(firstValueFrom(this.http.get<ExemptionYearInfo[]>(url)));
      if (years?.some((year) => year.id === id)) return household.id;
    }
    return null;
  }

  private fail(id: string, error: ApiError | null): void {
    this.failures.update((known) => {
      const failures = new Map(known);
      if (error) failures.set(id, error);
      else failures.delete(id);
      return failures;
    });
  }

  /**
   * Keeps a year as the API answered it, and brings its sums into the list. The API answers the user's
   * own in every household, so in a shared one only a year of its list counts.
   */
  private keep(year: ExemptionYearDetail, readIn = year.householdId): void {
    if (readIn !== this.households.activeId()) return;
    const listed = this.years()?.find(({ id }) => id === year.id);
    if (!listed && year.householdId !== readIn) return;
    this.details.update((known) => new Map(known).set(year.id, { year, readIn }));
    const summary = summaryOf(year);
    if (JSON.stringify(listed) !== JSON.stringify(summary)) this.yearRecords.put(summary, readIn);
  }

  /** The years of a person, alone or in a couple. */
  yearsOf(personId: string): ExemptionYearInfo[] {
    return (this.years() ?? []).filter(({ holder }) =>
      holder.persons.some(({ id }) => id === personId),
    );
  }

  /** The year of a person in a tax year: they have at most one. */
  yearWith(personId: string, taxYear: number): ExemptionYearInfo | null {
    return this.yearsOf(personId).find((year) => year.taxYear === taxYear) ?? null;
  }

  /**
   * Starts a year of a person or a couple. The same body can be sent again after a lost answer (ADR
   * 0017). If exactly these persons have one already, it is that one.
   */
  async startYear(
    householdId: string,
    body: ExemptionYearCreateRequest,
  ): Promise<ExemptionYearInfo> {
    const url = `/api/households/${householdId}/exemption-years`;
    try {
      return await this.change(this.http.post<ExemptionYearDetail>(url, body));
    } catch (error) {
      if (!YEAR_MAY_EXIST.some((code) => hasErrorCode(error, code))) throw error;
      await this.refresh();
      const { personIds, taxYear } = body;
      const found = personIds.map((id) => this.yearWith(id, taxYear));
      const [year] = found;
      const same = found.every((one) => one?.id === year?.id);
      if (year && same && year.holder.persons.length === personIds.length) return year;
      throw error;
    }
  }

  /** B15: the year goes with its orders to the holder of these persons. */
  assess(id: string, personIds: string[]): Promise<ExemptionYearDetail> {
    const body: ExemptionYearUpdateRequest = { personIds };
    return this.change(this.http.patch<ExemptionYearDetail>(`/api/exemption-years/${id}`, body));
  }

  /** Copies the orders of a year into the next tax year, which must have none; answers that year. */
  takeOver(id: string): Promise<ExemptionYearDetail> {
    return this.change(
      this.http.post<ExemptionYearDetail>(`/api/exemption-years/${id}/rollover`, null),
    );
  }

  /** Deletes a year without orders; one that is gone already is no failure. */
  removeYear(id: string): Promise<void> {
    const request = this.http.delete<null>(`/api/exemption-years/${id}`).pipe(
      catchError((error: unknown) => {
        return toApiError(error).status === 404 ? of(null) : throwError(() => error);
      }),
    );
    return this.yearRecords.remove(request, id);
  }

  private async change(request: Observable<ExemptionYearDetail>): Promise<ExemptionYearDetail> {
    const year = await this.households.send(request);
    this.writes++;
    this.keep(year);
    return year;
  }

  /** B12. The same body can be sent again after a lost answer (ADR 0017). */
  addOrder(yearId: string, body: ExemptionOrderCreateRequest): Promise<ExemptionOrderInfo> {
    const url = `/api/exemption-years/${yearId}/orders`;
    return this.changeIn(yearId, this.http.post<ExemptionOrderInfo>(url, body));
  }

  /** B12 in edit mode: only the fields to change. */
  updateOrder(
    { id, exemptionYearId }: ExemptionOrderInfo,
    body: ExemptionOrderUpdateRequest,
  ): Promise<ExemptionOrderInfo> {
    const url = `/api/exemption-orders/${id}`;
    return this.changeIn(exemptionYearId, this.http.patch<ExemptionOrderInfo>(url, body));
  }

  /** Deletes an order for good; `409 EXEMPTION_ORDER_HAS_USAGES` while it has usages. */
  async removeOrder({ id, exemptionYearId }: ExemptionOrderInfo): Promise<void> {
    const url = `/api/exemption-orders/${id}`;
    await this.changeIn(exemptionYearId, this.http.delete<null>(url));
  }

  /**
   * Sends a change of an order or a usage of a year. The sums of the year come from the API, so it is
   * read after the change; that may fail alone.
   */
  async changeIn<T>(yearId: string, request: Observable<T>): Promise<T> {
    const answer = await this.households.send(request);
    this.writes++;
    await this.loadYear(yearId);
    return answer;
  }

  /** The banks of the accounts the user can see, for B12; none if they cannot be read. */
  async ownBanks(householdId: string): Promise<readonly BankKey[]> {
    const url = `/api/households/${householdId}/exemption-banks`;
    try {
      return (await this.households.send(this.http.get<ExemptionBanksResponse>(url))).bankKeys;
    } catch {
      return [];
    }
  }

  /** Reads the allowances, which are the same for everybody; without them only a text is shorter. */
  async loadAllowances(): Promise<void> {
    if (this.allowanceRows() !== null) return;
    try {
      this.allowanceRows.set(
        await this.households.send(
          this.http.get<ExemptionAllowanceInfo[]>('/api/exemption-allowances'),
        ),
      );
    } catch {
      // Asked for again the next time.
    }
  }

  /** B32. The same body can be sent again after a lost answer (ADR 0017). */
  addPerson(householdId: string, body: PersonCreateRequest): Promise<PersonInfo> {
    return this.personRecords.save(
      this.http.post<PersonInfo>(`/api/households/${householdId}/persons`, body),
    );
  }

  /** B32 in edit mode. */
  renamePerson(id: string, name: string): Promise<PersonInfo> {
    const body: PersonUpdateRequest = { name };
    return this.personRecords.save(this.http.patch<PersonInfo>(`/api/persons/${id}`, body));
  }

  /** Deletes a person for good; `409 PERSON_HAS_HOLDERS` while they have a year. */
  deletePerson(id: string): Promise<void> {
    return this.personRecords.remove(this.http.delete<null>(`/api/persons/${id}`), id);
  }
}
