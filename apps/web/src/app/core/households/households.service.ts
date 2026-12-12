import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import type {
  CreatedHouseholdInvitation,
  HouseholdCreateRequest,
  HouseholdDetail,
  HouseholdInvitationCreateRequest,
  HouseholdInvitationPage,
  HouseholdMemberInfo,
  HouseholdSummary,
  HouseholdUpdateRequest,
  InvitationAcceptRequest,
  MemberUpdateRequest,
  PreferencesResponse,
  PreferencesUpdateRequest,
} from '@fintrack/shared';
import { firstValueFrom } from 'rxjs';
import { SessionService } from '../auth/session.service';
import { OfflineCache } from '../offline/offline-cache';

/**
 * A created or renewed invitation as the web app reads it: once invitations are mailed, `link` is
 * `null` for an e-mail invitation (the link is only in the mail). Nullable here even where the shared
 * type still says `string`, so the sheets never offer "Copy link" without a link.
 */
export type IssuedInvitation = Omit<CreatedHouseholdInvitation, 'link'> & { link: string | null };

/**
 * A household of the user as the app knows it: the summary of `GET /api/households`, or – until
 * that list is loaded – the entry of `GET /api/auth/me`, which has no member count (`null`).
 */
export type KnownHousehold = Omit<HouseholdSummary, 'memberCount'> & {
  memberCount: number | null;
};

/**
 * The user's households and the active one (B17, B18, S13). The active household is the
 * session's (`activeHouseholdId` of `GET /api/auth/me`); the list with member counts comes from
 * `GET /api/households`. Whenever the server changes the active household itself – creating a
 * household, accepting an invitation, leaving or dissolving one – `refresh()` reads both again.
 * The server stays the authority for permissions (ADR 0011); the list is only what it said.
 */
@Injectable({ providedIn: 'root' })
export class HouseholdsService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(SessionService);
  private readonly offlineCache = inject(OfflineCache);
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

  constructor() {
    // Nothing of a previous user may stay (sign-out, another user signed in; ADR 0014).
    const subscription = this.session.ended.subscribe(() => this.summaries.set(null));
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
  }

  /** `GET /api/households`: the list with roles and member counts. */
  async load(): Promise<void> {
    this.summaries.set(await firstValueFrom(this.http.get<HouseholdSummary[]>('/api/households')));
  }

  /** Reads the session and the list again after the server changed them. */
  async refresh(): Promise<void> {
    await this.session.refresh();
    await this.load();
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
   * household must not stay, so the offline cache is cleared; pages reload on the new id.
   */
  async switchTo(id: string): Promise<void> {
    const body: PreferencesUpdateRequest = { activeHouseholdId: id };
    const preferences = await firstValueFrom(
      this.http.patch<PreferencesResponse>('/api/me/preferences', body),
    );
    this.offlineCache.clear();
    this.session.updatePreferences(preferences);
  }

  /** B18: creates a shared household; the server makes it active. */
  async create(name: string): Promise<HouseholdDetail> {
    const body: HouseholdCreateRequest = { name };
    const created = await firstValueFrom(this.http.post<HouseholdDetail>('/api/households', body));
    this.offlineCache.clear();
    await this.refreshQuietly();
    return created;
  }

  /** B19 and S13: changes the name or sharing switches of a household (admins). */
  async update(id: string, body: HouseholdUpdateRequest): Promise<HouseholdDetail> {
    const detail = await firstValueFrom(
      this.http.patch<HouseholdDetail>(`/api/households/${id}`, body),
    );
    if (body.name !== undefined) await this.refreshQuietly();
    return detail;
  }

  /**
   * S13: leaves a shared household, or dissolves it (admins). The server falls back to the private
   * household where this one was active, so the session and the list are read again.
   */
  async leave(id: string, dissolve = false): Promise<void> {
    await firstValueFrom(
      dissolve
        ? this.http.delete<null>(`/api/households/${id}`)
        : this.http.post<null>(`/api/households/${id}/leave`, null),
    );
    this.offlineCache.clear();
    await this.refreshQuietly();
  }

  /** B22: changes the role or `canEdit` of a member (admins). */
  updateMember(
    id: string,
    userId: string,
    body: MemberUpdateRequest,
  ): Promise<HouseholdMemberInfo> {
    return firstValueFrom(
      this.http.patch<HouseholdMemberInfo>(`/api/households/${id}/members/${userId}`, body),
    );
  }

  /** B22: removes a member (admins). */
  async removeMember(id: string, userId: string): Promise<void> {
    await firstValueFrom(this.http.delete<null>(`/api/households/${id}/members/${userId}`));
  }

  /** B20: invites a person (admins); the answer carries the link, once. */
  invite(id: string, body: HouseholdInvitationCreateRequest): Promise<IssuedInvitation> {
    return firstValueFrom(
      this.http.post<IssuedInvitation>(`/api/households/${id}/invitations`, body),
    );
  }

  /** B21: a new link, or the e-mail again; 7 more days either way. */
  renewInvitation(id: string, invitationId: string): Promise<IssuedInvitation> {
    return firstValueFrom(
      this.http.post<IssuedInvitation>(
        `/api/households/${id}/invitations/${invitationId}/renew`,
        null,
      ),
    );
  }

  /** B21: revokes an invitation. */
  async revokeInvitation(id: string, invitationId: string): Promise<void> {
    await firstValueFrom(
      this.http.delete<null>(`/api/households/${id}/invitations/${invitationId}`),
    );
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
    this.offlineCache.clear();
    await this.refreshQuietly();
    return joined;
  }

  /** S13: the household with its sharing switches. */
  detail(id: string): Promise<HouseholdDetail> {
    return firstValueFrom(this.http.get<HouseholdDetail>(`/api/households/${id}`));
  }

  /** S13: the members in the order they joined; e-mail addresses only for admins. */
  members(id: string): Promise<HouseholdMemberInfo[]> {
    return firstValueFrom(this.http.get<HouseholdMemberInfo[]>(`/api/households/${id}/members`));
  }

  /** S13 (admins): the newest 100 invitations with their derived status. */
  invitations(id: string): Promise<HouseholdInvitationPage> {
    return firstValueFrom(
      this.http.get<HouseholdInvitationPage>(`/api/households/${id}/invitations`, {
        params: { page: 1, pageSize: 100 },
      }),
    );
  }
}
