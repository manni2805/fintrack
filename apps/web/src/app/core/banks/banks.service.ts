import { HttpClient } from '@angular/common/http';
import { Injectable, computed, effect, inject, untracked } from '@angular/core';
import { BANK_LOGO_TYPES, type BankInfo, type BankKey } from '@fintrack/shared';
import { type ApiError, SessionOverError, toApiError } from '../api/api-error';
import { HouseholdList } from '../households/household-list';
import { HouseholdsService } from '../households/households.service';
import { Connectivity } from '../network/connectivity';
import { readAgain } from '../network/read-again';

/** The address of a logo; the version makes an open page draw a replaced one. */
const logoUrl = (householdId: string, key: BankKey) =>
  `/api/households/${householdId}/bank-logos/${key}`;

/** The API recognises a file by its content, but would read a JSON or form type as such. */
const mediaType = (file: File) =>
  BANK_LOGO_TYPES.find((type) => type === file.type) ?? 'application/octet-stream';

/** Without an answer, or after an error in the middle of it, a change may be stored all the same. */
const isUnsure = ({ status, code }: ApiError) => status === 0 || (status >= 500 && code === null);

/**
 * The banks of the catalogue and the own logos of the active household (S17, B27, ADR 0029): the one
 * place that knows which picture a bank has. A page that shows banks injects it and asks `logoOf()`.
 *
 * The banks are read with the first of these pages and after a switch of the household, not per row
 * and not per page; S17 reads them again. Without them every bank shows its initials.
 */
@Injectable({ providedIn: 'root' })
export class BanksService {
  private readonly http = inject(HttpClient);
  private readonly households = inject(HouseholdsService);
  private readonly online = inject(Connectivity).online;
  private readonly records = new HouseholdList<BankInfo>({
    path: 'banks',
    right: 'household.read',
  });

  /** The catalogue in its order; `null` until it is known. */
  readonly list = this.records.list;
  /** Why there is no list, or no newer one. */
  readonly error = this.records.error;
  /** Whether the user may upload and remove logos in the active household (ADR 0011). */
  readonly canChange = computed(() => this.households.can('bankLogos.manage'));

  constructor() {
    readAgain(() => void this.load());
    effect(() => {
      if (this.households.activeId()) untracked(() => void this.load());
    });
  }

  /** Reads the banks of the active household; a failure is in `error`. */
  load(): Promise<void> {
    return this.records.load();
  }

  /**
   * The own logo of a bank for `src` of its `pn-avatar`; without one, and for a bank entered as a
   * name, nothing, and the avatar shows the initials. The device keeps no logos (ADR 0028), so there
   * are none either while FinTrack cannot be reached.
   */
  logoOf(key: BankKey | null): string | undefined {
    const householdId = this.households.activeId();
    if (key === null || householdId === null || !this.online()) return undefined;
    const version = this.versionOf(key);
    return version === null ? undefined : `${logoUrl(householdId, key)}?v=${version}`;
  }

  /** The version of the own logo; `null` without one. */
  versionOf(key: BankKey): string | null {
    return this.list()?.find((bank) => bank.key === key)?.logoVersion ?? null;
  }

  /** Uploads a file as the own logo of a bank, in place of the one there is. */
  async upload(householdId: string, key: BankKey, file: File): Promise<void> {
    const before = this.versionOf(key);
    const headers = { 'Content-Type': mediaType(file) };
    try {
      const { logoVersion } = await this.households.send(
        this.http.put<BankInfo>(logoUrl(householdId, key), file, { headers }),
      );
      this.show(householdId, key, logoVersion);
    } catch (error) {
      const done = (version: string | null) => version !== null && version !== before;
      if (!(await this.isStored(householdId, key, error, done))) throw error;
    }
  }

  /** Removes the own logo of a bank; one that is gone already is no failure. */
  async remove(householdId: string, key: BankKey): Promise<void> {
    try {
      await this.households.send(this.http.delete<null>(logoUrl(householdId, key)));
      this.show(householdId, key, null);
    } catch (error) {
      if (!(await this.isStored(householdId, key, error, (version) => version === null)))
        throw error;
    }
  }

  private show(householdId: string, key: BankKey, logoVersion: string | null): void {
    this.records.change(householdId, (banks) =>
      banks.map((bank) => (bank.key === key ? { ...bank, logoVersion } : bank)),
    );
  }

  /** After a lost answer: whether the banks, read again, show that the change was made. */
  private async isStored(
    householdId: string,
    key: BankKey,
    thrown: unknown,
    done: (version: string | null) => boolean,
  ): Promise<boolean> {
    if (thrown instanceof SessionOverError || !isUnsure(toApiError(thrown))) return false;
    if (householdId !== this.households.activeId()) return false;
    await this.records.reload();
    // Only an answer of FinTrack counts, not what the device has kept.
    return (
      this.online() &&
      this.error() === null &&
      householdId === this.households.activeId() &&
      done(this.versionOf(key))
    );
  }
}
