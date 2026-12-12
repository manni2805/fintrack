// Household fixtures for specs: the private household of `me()` and a shared one, as the API
// returns them. Used by specs only.
import type {
  HouseholdDetail,
  HouseholdInvitationInfo,
  HouseholdMemberInfo,
  HouseholdSummary,
  MeResponse,
} from '@fintrack/shared';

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
  ...overrides,
});

export const sharedSummary = (overrides: Partial<HouseholdSummary> = {}): HouseholdSummary => ({
  id: SHARED_ID,
  name: 'Wir zwei',
  isPrivate: false,
  role: 'admin',
  canEdit: true,
  memberCount: 2,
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

/** `me()` as a member of the given households, with `active` as the active one. */
export function withHouseholds(
  user: MeResponse,
  households: HouseholdSummary[],
  active = households[0]?.id ?? null,
): MeResponse {
  return {
    ...user,
    households: households.map(({ id, name, isPrivate, role, canEdit }) => ({
      id,
      name,
      isPrivate,
      role,
      canEdit,
    })),
    activeHouseholdId: active,
  };
}
