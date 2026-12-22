import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type HouseholdMembership,
  NOTIFICATION_KINDS,
  balanceCheckFrom,
  canSeeNotification,
  isNotificationOn,
  notificationPreferences,
} from './index.js';

describe('notificationPreferences (S19)', () => {
  it('fills every missing key with its default', () => {
    expect(notificationPreferences({})).toEqual({
      rateReminder: { on: true, lead: 1 },
      rateExecuted: true,
      goalDue: { on: true, lead: 7 },
      goalReached: true,
      accountAttention: true,
      householdActivity: true,
      exemption80: true,
      lockScreen: 'noAmounts',
    });
    expect(notificationPreferences({})).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
  });

  it('keeps the stored values', () => {
    const stored = {
      rateReminder: { on: false, lead: 3 },
      rateExecuted: false,
      goalDue: { on: true, lead: 1 },
      goalReached: false,
      accountAttention: false,
      householdActivity: false,
      exemption80: false,
      lockScreen: 'minimal',
    };
    expect(notificationPreferences(stored)).toEqual(stored);
  });

  it.each([
    ['not an object', 'on'],
    ['null', null],
    ['an array', [true]],
  ])('takes the defaults for a stored value that is %s', (_, stored) => {
    expect(notificationPreferences(stored)).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
  });

  it('takes the default for each key whose stored value does not fit, and drops unknown keys', () => {
    expect(
      notificationPreferences({
        rateReminder: { on: false, lead: 5 },
        goalDue: { on: 'yes', lead: 3 },
        goalReached: 'no',
        lockScreen: 'everything',
        somethingElse: true,
      }),
    ).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
  });

  it('never returns the default object itself', () => {
    const preferences = notificationPreferences({});
    preferences.rateReminder.lead = 7;
    expect(DEFAULT_NOTIFICATION_PREFERENCES.rateReminder.lead).toBe(1);
  });
});

/** Every kind but `admin`, which is about the account: it needs no right and is always on. */
const HOUSEHOLD_KINDS = NOTIFICATION_KINDS.filter((kind) => kind !== 'admin');

describe('isNotificationOn', () => {
  it('reads the switch of plain kinds and of kinds with a lead time', () => {
    const preferences = notificationPreferences({
      rateReminder: { on: false, lead: 1 },
      goalReached: false,
    });
    expect(HOUSEHOLD_KINDS.filter((kind) => isNotificationOn(preferences, kind))).toEqual([
      'rateExecuted',
      'goalDue',
      'accountAttention',
      'householdActivity',
      'exemption80',
    ]);
    expect(
      isNotificationOn(notificationPreferences({ householdActivity: false }), 'householdActivity'),
    ).toBe(false);
  });
});

describe('canSeeNotification (ADR 0011)', () => {
  const member = (change: Partial<HouseholdMembership> = {}): HouseholdMembership => ({
    isPrivate: false,
    role: 'member',
    canEdit: false,
    shareGoals: true,
    shareRates: true,
    shareBalances: true,
    shareExemption: true,
    ...change,
  });
  const visible = (membership: HouseholdMembership) =>
    HOUSEHOLD_KINDS.filter((kind) => canSeeNotification(membership, kind));

  it('shows every kind while every area is shared', () => {
    expect(visible(member())).toEqual(HOUSEHOLD_KINDS);
  });

  it('needs the goals for goals and savings rates, and the rates for savings rates', () => {
    expect(visible(member({ shareGoals: false }))).toEqual([
      'accountAttention',
      'householdActivity',
      'exemption80',
    ]);
    expect(visible(member({ shareRates: false }))).toEqual([
      'goalDue',
      'goalReached',
      'accountAttention',
      'householdActivity',
      'exemption80',
    ]);
  });

  it('needs the accounts for “Check balance”', () => {
    expect(visible(member({ shareBalances: false }))).toEqual([
      'rateReminder',
      'rateExecuted',
      'goalDue',
      'goalReached',
      'householdActivity',
      'exemption80',
    ]);
  });

  it('needs the tax exemption for its 80 % notification, also for an admin', () => {
    expect(visible(member({ shareExemption: false }))).not.toContain('exemption80');
    expect(visible(member({ role: 'admin', shareExemption: false }))).not.toContain('exemption80');
  });

  it('shows the household activity to every member, whatever is shared', () => {
    const nothingShared = member({
      shareGoals: false,
      shareRates: false,
      shareBalances: false,
      shareExemption: false,
    });
    expect(visible(nothingShared)).toEqual(['householdActivity']);
  });

  it('shows an admin every kind, whatever is shared', () => {
    const admin = member({
      role: 'admin',
      shareGoals: false,
      shareRates: false,
      shareBalances: false,
    });
    expect(visible(admin)).toEqual(HOUSEHOLD_KINDS);
  });
});

describe('balanceCheckFrom (S06, S07)', () => {
  const DAY = 24 * 60 * 60 * 1000;

  it('is 30 days after the balance was set', () => {
    expect(
      balanceCheckFrom({
        balanceUpdatedAt: '2026-11-01T10:00:00.000Z',
        attentionIgnoredAt: null,
      }).toISOString(),
    ).toBe(new Date(Date.parse('2026-11-01T10:00:00.000Z') + 30 * DAY).toISOString());
  });

  it('is 30 days after “Ignore” when that was later', () => {
    expect(
      balanceCheckFrom({
        balanceUpdatedAt: '2026-09-01T10:00:00.000Z',
        attentionIgnoredAt: '2026-11-01T10:00:00.000Z',
      }).toISOString(),
    ).toBe('2026-12-01T10:00:00.000Z');
    expect(
      balanceCheckFrom({
        balanceUpdatedAt: '2026-11-01T10:00:00.000Z',
        attentionIgnoredAt: '2026-09-01T10:00:00.000Z',
      }).toISOString(),
    ).toBe('2026-12-01T10:00:00.000Z');
  });
});
