// Household fixtures for specs: the private household of `me()` and a shared one, as the API
// returns them. Used by specs only.
import { ApplicationRef, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type {
  HouseholdDetail,
  HouseholdInvitationInfo,
  HouseholdMemberInfo,
  HouseholdSharing,
  HouseholdSummary,
  MeResponse,
} from '@fintrack/shared';
import { PnSheet, type PnSheetRef } from '@manni2805/pane/sheet';
import { http, settle } from './test-app';

export const PRIVATE_ID = '22222222-2222-4222-8222-222222222222';
export const SHARED_ID = '33333333-3333-4333-8333-333333333333';
export const USER_ID = '11111111-1111-4111-8111-111111111111';
export const OTHER_ID = '44444444-4444-4444-8444-444444444444';

export const privateSummary = (overrides: Partial<HouseholdSummary> = {}): HouseholdSummary => ({
  id: PRIVATE_ID,
  name: null,
  isPrivate: true,
  role: 'admin',
  canEdit: true,
  memberCount: 1,
  timeZone: 'Europe/Berlin',
  ...overrides,
});

export const sharedSummary = (overrides: Partial<HouseholdSummary> = {}): HouseholdSummary => ({
  id: SHARED_ID,
  name: 'Wir zwei',
  isPrivate: false,
  role: 'admin',
  canEdit: true,
  memberCount: 2,
  timeZone: 'Europe/Berlin',
  ...overrides,
});

export const detailOf = (
  summary: HouseholdSummary,
  overrides: Partial<HouseholdDetail> = {},
): HouseholdDetail => ({
  ...summary,
  shareGoals: true,
  shareRates: true,
  shareBalances: true,
  shareExemption: true,
  createdAt: '2026-12-01T08:00:00.000Z',
  ...overrides,
});

export const memberInfo = (overrides: Partial<HouseholdMemberInfo> = {}): HouseholdMemberInfo => ({
  userId: USER_ID,
  name: 'Test User',
  email: 'user@example.com',
  role: 'admin',
  canEdit: true,
  joinedAt: '2026-12-01T08:00:00.000Z',
  ...overrides,
});

export const invitationInfo = (
  overrides: Partial<HouseholdInvitationInfo> = {},
): HouseholdInvitationInfo => ({
  id: '55555555-5555-4555-8555-555555555555',
  via: 'link',
  email: null,
  status: 'pending',
  canEdit: false,
  createdAt: '2026-12-10T08:00:00.000Z',
  expiresAt: '2026-12-17T08:00:00.000Z',
  invitedByName: 'Test User',
  ...overrides,
});

/**
 * `me()` as a member of the given households, with `active` as the active one. It shares
 * everything, except what `sharing` switches off.
 */
export function withHouseholds(
  user: MeResponse,
  households: HouseholdSummary[],
  active = households[0]?.id ?? null,
  sharing: Partial<HouseholdSharing> = {},
): MeResponse {
  const current = households.find(({ id }) => id === active);
  return {
    ...user,
    households: households.map(({ id, name, isPrivate, role, canEdit, timeZone }) => ({
      id,
      name,
      isPrivate,
      role,
      canEdit,
      timeZone,
    })),
    activeHouseholdId: active,
    activeMembership: current
      ? {
          householdId: current.id,
          isPrivate: current.isPrivate,
          role: current.role,
          canEdit: current.canEdit,
          shareGoals: true,
          shareRates: true,
          shareBalances: true,
          shareExemption: true,
          ...sharing,
        }
      : null,
  };
}

/**
 * Answers a switch to the household that is active for `after`: the change of the preferences, then
 * the session, which brings the rights in the new household.
 */
export async function answerSwitch(after: MeResponse): Promise<void> {
  const patch = http().expectOne({ method: 'PATCH', url: '/api/me/preferences' });
  const activeHouseholdId = after.activeHouseholdId;
  expect(patch.request.body).toEqual({ activeHouseholdId });
  patch.flush({ ...after.preferences, activeHouseholdId });
  await settle();
  http().expectOne('/api/auth/me').flush(after);
  await settle();
}

/** Answers what the app reads again after a refusal (403, 404): the session and the households. */
export async function answerRefresh(
  after: MeResponse,
  summaries: HouseholdSummary[] = [privateSummary(), sharedSummary()],
): Promise<void> {
  await settle();
  http().expectOne('/api/auth/me').flush(after);
  await settle();
  http().expectOne('/api/households').flush(summaries);
  await settle();
}

/** Opens a sheet with `PnSheet.open()` as a page would; `refresh` runs change detection. */
export async function openSheet<R = unknown>(
  component: Type<unknown>,
  data: unknown,
): Promise<{ sheet: HTMLElement; ref: PnSheetRef<R>; refresh: () => Promise<void> }> {
  const ref = TestBed.inject(PnSheet).open<R>(component, data, { title: 'Sheet' });
  const refresh = async () => {
    await settle();
    TestBed.inject(ApplicationRef).tick();
    await settle();
  };
  await refresh();
  const sheet = document.body.querySelector<HTMLElement>('.pn-sheet');
  if (!sheet) throw new Error('no sheet');
  return { sheet, ref, refresh };
}

/** Answers what S13 loads for a household: detail, members and (admins) invitations. */
export async function answerHousehold(
  detail: HouseholdDetail,
  members: HouseholdMemberInfo[],
  invitations: HouseholdInvitationInfo[] | null = null,
  signupAllowed = true,
): Promise<void> {
  http()
    .expectOne({ method: 'GET', url: `/api/households/${detail.id}` })
    .flush(detail);
  http()
    .expectOne({ method: 'GET', url: `/api/households/${detail.id}/members` })
    .flush(members);
  await settle();
  if (invitations) {
    http()
      .expectOne({
        method: 'GET',
        url: `/api/households/${detail.id}/invitations?page=1&pageSize=100`,
      })
      .flush({
        items: invitations,
        total: invitations.length,
        page: 1,
        pageSize: 100,
        signupAllowed,
      });
  }
}
