import { HttpClient, HttpContext } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import {
  type CreatedHouseholdInvitation,
  type HouseholdAction,
  type HouseholdCreateRequest,
  type HouseholdDetail,
  type HouseholdInvitationCreateRequest,
  type HouseholdInvitationPage,
  type HouseholdMemberInfo,
  type HouseholdMembership,
  type HouseholdSharing,
  type HouseholdSummary,
  type HouseholdUpdateRequest,
  type InvitationAcceptRequest,
  type MemberUpdateRequest,
  type PreferencesResponse,
  type PreferencesUpdateRequest,
  canPerform,
} from '@fintrack/shared';
import { ErrorCode } from '@fintrack/shared/error-code';
import { type Observable, firstValueFrom } from 'rxjs';
import { ApiError } from '../api/api-error';
import { NO_REPLAY } from '../api/skip-relogin';
import { SessionService } from '../auth/session.service';
import { OfflineCache } from '../offline/offline-cache';

/**
 * A household of the user as the app knows it: the summary of `GET /api/households`, or – until
 * that list is loaded – the entry of `GET /api/auth/me`, which has no member count (`null`).
 */
export type KnownHousehold = Omit<HouseholdSummary, 'memberCount'> & {
  memberCount: number | null;
};

/** 403 and 404 of the policy (ADR 0011), not of the CSRF check. */
const REFUSALS: ReadonlySet<string | null> = new Set([ErrorCode.FORBIDDEN, ErrorCode.NOT_FOUND]);

const allSwitches = (on: boolean): HouseholdSharing => ({
  shareGoals: on,
  shareRates: on,
  shareBalances: on,
  shareExemption: on,
});

/**
 * The user's households and the active one (B17, B18, S13). The active household is the
 * session's (`activeHouseholdId` of `GET /api/auth/me`); the list with member counts comes from
 * `GET /api/households`. Whenever the server changes the active household itself – creating a
 * household, accepting an invitation, leaving or dissolving one – `refresh()` reads both again.
 *
 * `can()` says what the user may do in the active household, e.g. which areas have a tab. It asks
 * the shared policy (ADR 0011) with `activeMembership` of the session, so the app knows it at its
 * start; every later answer with a role or a switch of that household updates it. The server stays
 * the authority.
 */
@Injectable({ providedIn: 'root' })
export class HouseholdsService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);
  private readonly offlineCache = inject(OfflineCache);
  private refreshing: Promise<void> | null = null;
  private readonly summaries = signal<HouseholdSummary[] | null>(null);

  /** Id of the active household; `null` while signed out. */
  readonly activeId = computed(() => this.session.me()?.activeHouseholdId ?? null);
  /** The user's households, the private one first. */
  readonly households = computed<KnownHousehold[]>(() => {
    const loaded = this.summaries();
    if (loaded) return loaded;
    return (this.session.me()?.households ?? []).map((h) => ({ ...h, memberCount: null }));
  });
  /** The active household, or `null` while it is unknown. */
  readonly active = computed(
    () => this.households().find((household) => household.id === this.activeId()) ?? null,
  );

  /** The membership in the active household with its sharing switches; `null` without one. */
  readonly membership = computed<HouseholdMembership | null>(() => {
    const id = this.activeId();
    return id === null ? null : this.membershipIn(id);
  });

  constructor() {
    // Nothing of a previous user may stay (sign-out, another user signed in; ADR 0014).
    const subscription = this.session.ended.subscribe(() => this.summaries.set(null));
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  /**
   * The membership in one of the user's households. The switches are known only for the active one;
   * for another, or after a switch whose new rights could not be read, they count as off: a member
   * sees none of the areas then. In the private household they are always on.
   */
  membershipIn(id: string): HouseholdMembership | null {
    const known = this.session.me()?.activeMembership;
    if (known?.householdId === id) return known;
    const household = this.households().find((one) => one.id === id);
    return household ? { ...household, ...allSwitches(household.isPrivate) } : null;
  }

  /** Whether the user may do it in the active household (ADR 0011). */
  can(action: HouseholdAction): boolean {
    const membership = this.membership();
    return membership !== null && canPerform(membership, action);
  }

  /** `GET /api/households`: the list with roles and member counts. */
  async load(): Promise<void> {
    const summaries = await firstValueFrom(this.http.get<HouseholdSummary[]>('/api/households'));
    this.summaries.set(summaries);
    for (const { id, role, canEdit } of summaries) {
      this.session.updateMembership(id, { role, canEdit });
    }
  }

  /** Reads the session and the list again after the server changed them. */
  async refresh(): Promise<void> {
    await this.session.refresh();
    await this.load();
  }

  /**
   * Sends a request about a household or a record in it. A refusal (403, 404) can mean that the
   * role or a switch was changed meanwhile, so the rights are read again; the error goes on to the
   * caller at once.
   */
  async send<T>(request: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(request);
    } catch (error) {
      if (error instanceof ApiError && REFUSALS.has(error.code)) void this.refreshAfterRefusal();
      throw error;
    }
  }

  /** Reads the session and the list again, once for requests that were refused together. */
  refreshAfterRefusal(): Promise<void> {
    this.refreshing ??= this.refreshQuietly().finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  /** After a change that succeeded: a failed refresh must not look like a failed change. */
  private async refreshQuietly(): Promise<void> {
    try {
      await this.refresh();
    } catch {
      // The next page load reads the households again.
    }
  }

  /**
   * B17: makes another household active (`PATCH /api/me/preferences`). The data of the previous
   * household must not stay, so the offline cache is cleared; pages reload on the new id. The
   * session is read again, so the id and the rights there change together.
   */
  async switchTo(id: string): Promise<void> {
    const body: PreferencesUpdateRequest = { activeHouseholdId: id };
    const userId = this.session.user()?.id;
    const preferences = await this.send(
      this.http.patch<PreferencesResponse>('/api/me/preferences', body),
    );
    this.offlineCache.changeHousehold();
    try {
      await this.session.refresh();
    } catch {
      // Not for another user who has taken over meanwhile.
      if (this.session.user()?.id === userId) this.session.updatePreferences(preferences);
    }
  }

  /** B18: creates a shared household; the server makes it active. */
  async create(name: string): Promise<HouseholdDetail> {
    const body: HouseholdCreateRequest = { name };
    const created = await firstValueFrom(this.http.post<HouseholdDetail>('/api/households', body));
    this.offlineCache.changeHousehold();
    await this.refreshQuietly();
    return created;
  }

  /** B19, B39 and S13: changes the name, time zone or sharing switches of a household (admins). */
  async update(id: string, body: HouseholdUpdateRequest): Promise<HouseholdDetail> {
    const detail = await this.send(this.http.patch<HouseholdDetail>(`/api/households/${id}`, body));
    this.follow(detail);
    if (body.name !== undefined || body.timeZone !== undefined) await this.refreshQuietly();
    return detail;
  }

  /**
   * S13: leaves a shared household, or dissolves it (admins). The server falls back to the private
   * household where this one was active, so the session and the list are read again.
   * Neither is sent again after D02: leaving deletes the household as well if all others have left
   * meanwhile (ADR 0005).
   */
  async leave(id: string, dissolve = false): Promise<void> {
    const options = { context: new HttpContext().set(NO_REPLAY, true) };
    await this.send(
      dissolve
        ? this.http.delete<null>(`/api/households/${id}`, options)
        : this.http.post<null>(`/api/households/${id}/leave`, null, options),
    );
    this.offlineCache.changeHousehold();
    await this.refreshQuietly();
  }

  /** B22: changes the role or `canEdit` of a member (admins). */
  updateMember(
    id: string,
    userId: string,
    body: MemberUpdateRequest,
  ): Promise<HouseholdMemberInfo> {
    return this.send(
      this.http.patch<HouseholdMemberInfo>(`/api/households/${id}/members/${userId}`, body),
    );
  }

  /** B22: removes a member (admins). */
  async removeMember(id: string, userId: string): Promise<void> {
    await this.send(this.http.delete<null>(`/api/households/${id}/members/${userId}`));
  }

  /** B20: invites a person (admins); the answer carries the link, once. */
  invite(id: string, body: HouseholdInvitationCreateRequest): Promise<CreatedHouseholdInvitation> {
    return this.send(
      this.http.post<CreatedHouseholdInvitation>(`/api/households/${id}/invitations`, body),
    );
  }

  /** B21: a new link, or the e-mail again; 7 more days either way. */
  renewInvitation(id: string, invitationId: string): Promise<CreatedHouseholdInvitation> {
    return this.send(
      this.http.post<CreatedHouseholdInvitation>(
        `/api/households/${id}/invitations/${invitationId}/renew`,
        null,
      ),
    );
  }

  /** B21: revokes an invitation. */
  async revokeInvitation(id: string, invitationId: string): Promise<void> {
    await this.send(this.http.delete<null>(`/api/households/${id}/invitations/${invitationId}`));
  }

  /**
   * A05: joins the household of an invitation; the server makes it the active household, so the
   * session and the list are read again.
   */
  async accept(token: string): Promise<HouseholdSummary> {
    const body: InvitationAcceptRequest = { token };
    const joined = await firstValueFrom(
      this.http.post<HouseholdSummary>('/api/invitations/accept', body),
    );
    this.offlineCache.changeHousehold();
    await this.refreshQuietly();
    return joined;
  }

  /** S13: the household with its sharing switches. */
  async detail(id: string): Promise<HouseholdDetail> {
    const detail = await this.send(this.http.get<HouseholdDetail>(`/api/households/${id}`));
    this.follow(detail);
    return detail;
  }

  /** The rights and the time zone of the household follow what the server said last. */
  private follow(detail: HouseholdDetail): void {
    const { id, role, canEdit, timeZone, shareGoals, shareRates, shareBalances, shareExemption } =
      detail;
    const sharing = { shareGoals, shareRates, shareBalances, shareExemption };
    this.session.updateMembership(id, { role, canEdit, ...sharing });
    this.summaries.update(
      (list) => list?.map((one) => (one.id === id ? { ...one, timeZone } : one)) ?? null,
    );
  }

  /** S13: the members in the order they joined; e-mail addresses only for admins. */
  members(id: string): Promise<HouseholdMemberInfo[]> {
    return this.send(this.http.get<HouseholdMemberInfo[]>(`/api/households/${id}/members`));
  }

  /** S13 (admins): the newest 100 invitations with their derived status. */
  invitations(id: string): Promise<HouseholdInvitationPage> {
    return this.send(
      this.http.get<HouseholdInvitationPage>(`/api/households/${id}/invitations`, {
        params: { page: 1, pageSize: 100 },
      }),
    );
  }
}
