// Fixtures and helpers for the administration of the instance (ADR 0030). Used by specs only.
import { TestBed } from '@angular/core/testing';
import type { AdminUserInfo, AdminUserSummary, MeResponse } from '@fintrack/shared';
import { Connectivity } from '../app/core/network/connectivity';
import { failWith, http, me, openSignedIn } from './test-app';

export const USERS_URL = '/api/admin/users';
export const MIA_ID = '66666666-6666-4666-8666-666666666666';
export const MIA_URL = `${USERS_URL}/${MIA_ID}`;

/** The administrator as `GET /api/auth/me` returns them. */
export const adminMe = (language: 'de' | 'en' = 'en'): MeResponse =>
  me({ isInstanceAdmin: true }, language);

export const userSummary = (overrides: Partial<AdminUserSummary> = {}): AdminUserSummary => ({
  id: MIA_ID,
  name: 'Mia Kraus',
  email: 'mia@example.com',
  createdAt: '2025-02-25T08:00:00.000Z',
  lastSignInAt: null,
  mfaEnabled: false,
  isInstanceAdmin: false,
  deactivated: false,
  ...overrides,
});

export const userInfo = (overrides: Partial<AdminUserInfo> = {}): AdminUserInfo => ({
  ...userSummary(),
  signInMethod: 'password',
  sessionCount: 3,
  householdCount: 2,
  ...overrides,
});

/** Opens a page of the administration as the administrator, unless another user is given. */
export const openAdmin = (url: string, user = adminMe()) => openSignedIn(url, null, user);

/** The API refuses, and the session, read again, says who has the role now. */
export async function refuseAdmin(
  url: string | { method: string; url: string },
  refresh: () => Promise<void>,
  now = me({}, 'en'),
): Promise<void> {
  failWith(url, 403, 'FORBIDDEN');
  await refresh();
  http().expectOne('/api/auth/me').flush(now);
  await refresh();
}

/** FinTrack is back, so every open page reads its data again. */
export function readAgainNow(): void {
  const connectivity = TestBed.inject(Connectivity);
  connectivity.lost();
  connectivity.reached();
}
