import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import type {
  ExemptionAllowanceInfo,
  ExemptionYearDetail,
  ExemptionYearInfo,
  PersonCreateRequest,
  PersonInfo,
  PersonUpdateRequest,
} from '@fintrack/shared';
import { SessionService } from '../auth/session.service';
import { HouseholdList } from '../households/household-list';
import { HouseholdsService } from '../households/households.service';

/**
 * The tax exemption of the user's private household (S09, B32; ADR 0002, ADR 0027): its persons and
 * its exemption years with their holders. Reading never writes: a holder and a year exist only once
 * the user has made one, so a person without a year is known from the persons alone.
 *
 * Only the managing user has it, in the private household. The tax exemption that others share into a
 * household comes later; until then the area does not exist there.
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
    right: 'exemption.write',
  });
  /** The years that were opened, with their orders. */
  private readonly details = signal<ReadonlyMap<string, ExemptionYearDetail>>(new Map());
  private readonly allowanceRows = signal<ExemptionAllowanceInfo[] | null>(null);

  /** Whether the active household has the area. */
  readonly available = this.yearRecords.allowed;
  /** Everybody whose tax exemption the user keeps, the user first; `null` until they are known. */
  readonly persons = this.personRecords.list;
  /** The years of all holders by tax year; `null` until they are known. */
  readonly years = this.yearRecords.list;
  /** Why one of the lists is missing or not up to date. */
  readonly error = computed(() => this.personRecords.error() ?? this.yearRecords.error());
  /** The allowance of every tax year; `null` until it is known. */
  readonly allowances = this.allowanceRows.asReadonly();

  constructor() {
    const subscription = inject(SessionService).ended.subscribe(() => this.details.set(new Map()));
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  /** Reads the persons and the years; a failure is in `error`. */
  async load(): Promise<void> {
    await Promise.all([this.personRecords.load(), this.yearRecords.load()]);
  }

  /** A year with its orders as it was read last; `null` if it was not, or in another household. */
  year(id: string): ExemptionYearDetail | null {
    const year = this.details().get(id);
    return year?.householdId === this.households.activeId() ? year : null;
  }

  /** Reads a year with its orders for `year()`. */
  async loadYear(id: string): Promise<void> {
    const year = await this.households.send(
      this.http.get<ExemptionYearDetail>(`/api/exemption-years/${id}`),
    );
    if (year.householdId !== this.households.activeId()) return;
    this.details.update((known) => new Map(known).set(id, year));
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

  /** Whether the person has an exemption year, alone or in a couple, and so cannot be deleted. */
  hasYears(personId: string): boolean {
    return (this.years() ?? []).some(({ holder }) =>
      holder.persons.some(({ id }) => id === personId),
    );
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
