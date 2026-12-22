// Fixtures and helpers for the administration of the instance (ADR 0030). Used by specs only.
import { TestBed } from '@angular/core/testing';
import type {
  AdminOverview,
  AdminRegistration,
  AdminStatus,
  AdminUserInfo,
  AdminUserSummary,
  MeResponse,
} from '@fintrack/shared';
import { ReloginService } from '../app/core/auth/relogin.service';
import { Connectivity } from '../app/core/network/connectivity';
import { answerCsrf, failWith, http, me, openSignedIn, settle } from './test-app';

export const USERS_URL = '/api/admin/users';
export const MIA_ID = '66666666-6666-4666-8666-666666666666';
export const MIA_URL = `${USERS_URL}/${MIA_ID}`;

export const OVERVIEW_URL = '/api/admin/overview';

/** One user, and nothing to note. */
export const adminOverview = (overrides: Partial<AdminOverview> = {}): AdminOverview => ({
  users: { total: 1, deactivated: 0 },
  registrationMode: 'invite',
  openInvitations: 0,
  notes: { clientAddress: false, mailDisabled: false },
  ...overrides,
});

export const STATUS_URL = '/api/admin/status';
export const TEST_MAIL_URL = '/api/admin/test-mail';

/** A FinTrack without mail behind a reverse proxy that it knows. */
export const adminStatus = (overrides: Partial<AdminStatus> = {}): AdminStatus => ({
  localMfa: 'optional',
  mail: null,
  appUrl: 'https://fintrack.example.org',
  clientAddress: '192.168.1.23',
  clientAddressIsGateway: false,
  databaseSizeBytes: 48_300_000,
  lastRatesRunAt: null,
  ...overrides,
});

export const REGISTRATION_URL = '/api/admin/registration';

export const registration = (overrides: Partial<AdminRegistration> = {}): AdminRegistration => ({
  registrationMode: 'invite',
  householdInviteSignup: false,
  ...overrides,
});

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

/** Lets a change go out, with a new token if the app has none. */
export async function sendChange(): Promise<void> {
  await settle();
  const [csrf] = http().match('/api/auth/csrf');
  csrf?.flush({ csrfToken: 'csrf-1' });
  await settle();
}

/** Signs the same user in again in D02, which the request before has opened. */
export async function signInAgain(user = adminMe()): Promise<void> {
  await settle();
  const signedIn = TestBed.inject(ReloginService).signIn('my password 123');
  await settle();
  http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
  await answerCsrf('new');
  http().expectOne('/api/auth/me').flush(user);
  await signedIn;
  await settle();
}
