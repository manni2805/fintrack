// Notification fixtures for specs (S18, S19), as `GET /api/notifications` and
// `GET /api/me/preferences` answer. Used by specs only.
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  DEFAULT_PAGE_VIEWS,
  type NotificationInfo,
  type NotificationListResponse,
  type NotificationPreferences,
  type PreferencesResponse,
} from '@fintrack/shared';
import { PRIVATE_ID } from './households';

export const NOTIFICATION_ID = '66666666-6666-4666-8666-666666666666';
export const GOAL_ID = '77777777-7777-4777-8777-777777777777';
export const ACCOUNT_ID = '88888888-8888-4888-8888-888888888888';

/** An unread reminder of a savings rate in the private household, made on 18 December 2026. */
export const notificationInfo = (overrides: Partial<NotificationInfo> = {}): NotificationInfo => ({
  id: NOTIFICATION_ID,
  householdId: PRIVATE_ID,
  kind: 'rateReminder',
  params: { goalName: 'Urlaub Portugal', amountCents: 25_000, date: '2026-12-19' },
  target: { goalId: GOAL_ID },
  createdAt: '2026-12-18T07:46:00.000Z',
  readAt: null,
  ...overrides,
});

/** The answer of `GET /api/notifications`; the unread count follows the items unless given. */
export const notificationList = (
  items: NotificationInfo[] = [notificationInfo()],
  unreadCount = items.filter((item) => item.readAt === null).length,
): NotificationListResponse => ({ items, unreadCount });

/** The answer of `GET` / `PATCH /api/me/preferences` with these notification settings. */
export const preferencesWith = (
  notifications: Partial<NotificationPreferences> = {},
): PreferencesResponse => ({
  activeHouseholdId: PRIVATE_ID,
  theme: 'system',
  accent: 'petrol',
  palette: 'standard',
  language: 'en',
  notifications: {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    rateReminder: { ...DEFAULT_NOTIFICATION_PREFERENCES.rateReminder },
    goalDue: { ...DEFAULT_NOTIFICATION_PREFERENCES.goalDue },
    ...notifications,
  },
  pageViews: { [PRIVATE_ID]: DEFAULT_PAGE_VIEWS },
});
