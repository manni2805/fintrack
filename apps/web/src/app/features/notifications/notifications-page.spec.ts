import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode, type MeResponse, type NotificationListResponse } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import { GOAL_ID, goalInfo } from '../../../testing/accounts';
import { answerGoalParts } from '../../../testing/goals';
import {
  SHARED_ID,
  USER_ID,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import { notificationInfo, notificationList } from '../../../testing/notifications';
import {
  LEVEL_1,
  answerCsrf,
  button,
  click,
  failWith,
  http,
  me,
  openSignedIn,
  provideTestApp,
  settle,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { CLOCK } from '../../core/clock';
import { FINTRACK_ICONS, provideFinTrackIcons } from '../../core/icons/fintrack-icons';

const LIST = '/api/notifications';
/** “Now”: Friday, 18 December 2026, 10:00 local time. */
const NOW = new Date(2026, 11, 18, 10);
const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute).toISOString();

const today = notificationInfo({ id: 'a', createdAt: at(18, 8, 46) });
const yesterday = notificationInfo({
  id: 'b',
  kind: 'goalReached',
  params: { goalName: 'Auto', amountCents: 500_000 },
  createdAt: at(17, 21, 5),
  readAt: at(17, 22),
});
const earlier = notificationInfo({
  id: 'c',
  kind: 'accountAttention',
  householdId: SHARED_ID,
  params: { accountName: 'Tagesgeld', date: '2026-11-10' },
  target: { accountId: 'x' },
  createdAt: at(10, 6),
  readAt: at(10, 7),
});

describe('S18 notifications', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ routes, notifications: 'backend' }),
        provideFinTrackIcons(),
        { provide: CLOCK, useValue: () => NOW },
      ],
    }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  /** Opens S18; the page and the start of the session read the list once. */
  async function open(list: NotificationListResponse, user: MeResponse = me({}, 'en')) {
    const page = await openSignedIn('/notifications', null, user);
    http().expectOne({ method: 'GET', url: LIST }).flush(list);
    await page.refresh();
    return page;
  }
  const days = (root: HTMLElement) =>
    [...root.querySelectorAll('section')].map((section) => ({
      title: textOf(section.querySelector('h2')),
      rows: [...section.querySelectorAll('pn-list-row')].map((row) =>
        ['.pn-row-title', '.ft-notification-text', '.ft-notification-meta', '.pn-row-value'].map(
          (c) => textOf(row.querySelector(c)),
        ),
      ),
    }));
  const twoHouseholds = () => withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()]);

  it('marks one of the administration with its icon and its name, and shows only the time', async () => {
    const admin = notificationInfo({
      id: 'admin',
      householdId: null,
      kind: 'admin',
      params: { event: 'secondFactorReset' },
      target: {},
      createdAt: at(18, 9),
    });
    const { root } = await open(notificationList([admin, today]), twoHouseholds());
    const [first, second] = [...root.querySelectorAll('pn-list-row')];
    expect(first?.querySelector('.pn-row-icon path')?.getAttribute('d')).toBe(
      FINTRACK_ICONS['sliders'],
    );
    expect(textOf(first?.querySelector('.ft-notification-meta'))).toBe('09:00');
    expect(textOf(first?.querySelector('.ft-visually-hidden'))).toBe('Administration');
    expect(textOf(first?.querySelector('button.pn-row'))).toContain('reset Administration ');
    expect(second?.querySelector('.pn-row-icon path')).toBeNull();
    expect(textOf(second)).not.toContain('Administration');
  });

  it('shows a chevron only where a tap leads somewhere, and the icon for both about the role', async () => {
    const about = (event: string) =>
      notificationInfo({
        id: event,
        householdId: null,
        kind: 'admin',
        params: { event: event as never },
        target: {},
      });
    const { root } = await open(notificationList([about('roleReceived'), about('roleLost')]));
    const [received, lost] = [...root.querySelectorAll('pn-list-row')];
    expect(received?.querySelector('.pn-row-chev')).not.toBeNull();
    expect(lost?.querySelector('.pn-row-chev')).toBeNull();
    // It can still be marked as read.
    expect(lost?.querySelector('button.pn-row')).not.toBeNull();
    for (const row of [received, lost]) {
      expect(row?.querySelector('.pn-row-icon path')?.getAttribute('d')).toBe(
        FINTRACK_ICONS['sliders'],
      );
    }
  });

  it('wraps the titles, which are cut on a small phone otherwise', async () => {
    const { root } = await open(notificationList([today, yesterday]));
    const titles = [...root.querySelectorAll('.pn-row-title')];
    expect(titles).toHaveLength(2);
    for (const title of titles) {
      expect(title.querySelector('.ft-row-title-wrap')).not.toBeNull();
    }
  });

  it('lists the notifications by day, with what is unread', async () => {
    const { root } = await open(notificationList([today, yesterday, earlier]));
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(textOf(root.querySelector(LEVEL_1))).toBe('Notifications');
    expect(textOf(root.querySelector('.ft-notifications-unread'))).toBe('1 unread');
    expect(days(root)).toEqual([
      {
        title: 'Today',
        rows: [
          [
            'Upcoming savings rate',
            'On 19 December, €250.00 will be paid into “Urlaub Portugal”.',
            '08:46',
            'New',
          ],
        ],
      },
      {
        title: 'Yesterday',
        rows: [['Goal reached', '“Auto” is fully saved: €5,000.00.', '21:05', '']],
      },
      {
        title: '10 December',
        rows: [
          [
            'Check balance',
            'The balance of “Tagesgeld” hasn’t been updated since 10 November. Enter the current balance.',
            '06:00',
            '',
          ],
        ],
      },
    ]);
    expect(root.querySelectorAll('pn-badge[tone="accent"]')).toHaveLength(1);
    // The whole row is one button; its name reads title, text, time and “New” with spaces.
    const name = textOf(root.querySelector('[data-id="a"] button.pn-row'));
    expect(name).toBe(
      'Upcoming savings rate On 19 December, €250.00 will be paid into “Urlaub Portugal”. 08:46 New',
    );
  });

  it('names the household of each notification when the user has more than one', async () => {
    const { root } = await open(notificationList([today, earlier]), twoHouseholds());
    const values = [...root.querySelectorAll('.ft-notification-meta')].map(textOf);
    expect(values).toEqual(['08:46 · Private', '06:00 · Wir zwei']);
  });

  it('tells the reader about a change of their own rights in the second person', async () => {
    const mine = notificationInfo({
      id: 'm',
      kind: 'householdActivity',
      params: { change: 'canEdit', memberName: 'Test User', canEdit: true },
      target: { memberId: USER_ID },
    });
    const theirs = notificationInfo({
      id: 't',
      kind: 'householdActivity',
      params: { change: 'left' },
      target: {},
    });
    const { root } = await open(notificationList([mine, theirs]));
    expect([...root.querySelectorAll('.ft-notification-text')].map(textOf)).toEqual([
      'You may now edit.',
      'A deleted person left the household.',
    ]);
  });

  it('is in German as well', async () => {
    const { root } = await open(notificationList([today]), me({}, 'de'));
    expect(textOf(root.querySelector(LEVEL_1))).toBe('Mitteilungen');
    expect(textOf(root.querySelector('.ft-notifications-unread'))).toBe('1 ungelesen');
    expect(days(root)[0]?.title).toBe('Heute');
    expect(days(root)[0]?.rows[0]?.[2]).toBe('08:46 Uhr');
    expect(button(root, 'Alle gelesen')).toBeDefined();
  });

  it('shows Z13 with the way to the settings when there are none', async () => {
    const { root, refresh } = await open(notificationList([]));
    expect(textOf(root.querySelector('pn-empty-state'))).toContain('No notifications');
    expect(button(root, 'Mark all read')).toBeUndefined();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    click(root, 'Set up notifications');
    await refresh();
    expect(navigate).toHaveBeenCalledWith('/settings/notifications');
  });

  it('marks all as read; the title takes the focus of the button that goes', async () => {
    const { root, refresh } = await open(notificationList([today, yesterday]));
    const markAll = button(root, 'Mark all read');
    markAll?.focus();
    markAll?.click();
    await answerCsrf();
    http()
      .expectOne({ method: 'POST', url: `${LIST}/read-all` })
      .flush(null);
    await refresh();
    http()
      .expectOne(LIST)
      .flush(notificationList([{ ...today, readAt: at(18, 10) }, yesterday]));
    await refresh();
    expect(button(root, 'Mark all read')).toBeUndefined();
    expect(root.querySelector('pn-badge')).toBeNull();
    expect(textOf(root.querySelector('.ft-notifications-unread'))).toBe('Nothing unread');
    expect(document.activeElement?.matches(LEVEL_1)).toBe(true);
  });

  it('says why marking all as read failed and keeps the button', async () => {
    const { root, refresh } = await open(notificationList([today]));
    const shown = vi.spyOn(TestBed.inject(PnToast), 'show');
    click(root, 'Mark all read');
    await answerCsrf();
    failWith(`${LIST}/read-all`, 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    expect(shown).toHaveBeenCalledWith(expect.any(String), { tone: 'danger' });
    expect(button(root, 'Mark all read')).toBeDefined();
  });

  it('offers a retry when the list cannot be read', async () => {
    const page = await openSignedIn('/notifications', null, me({}, 'en'));
    failWith(LIST, 500, ErrorCode.INTERNAL_ERROR);
    await page.refresh();
    const banner = page.root.querySelector('pn-banner');
    expect(banner?.getAttribute('tone')).toBe('danger');
    click(page.root, 'Retry');
    http()
      .expectOne(LIST)
      .flush(notificationList([today]));
    await page.refresh();
    expect(days(page.root)).toHaveLength(1);
  });

  it('is read-only offline: the banner says why “Mark all read” is disabled', async () => {
    const { root, refresh } = await open(notificationList([today]));
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await refresh();
    expect(textOf(root.querySelector('pn-banner'))).toContain('You are offline');
    expect(button(root, 'Mark all read')?.disabled).toBe(true);
  });

  it('opens a goal, whose Back leads here with the focus on the row that was opened', async () => {
    const goal = { ...today, target: { goalId: GOAL_ID } };
    const { root, refresh } = await open(notificationList([goal, yesterday]));
    const router = TestBed.inject(Router);
    root.querySelector<HTMLButtonElement>('[data-id="a"] button.pn-row')?.click();
    await answerCsrf();
    http()
      .expectOne(`${LIST}/a`)
      .flush({ ...goal, readAt: at(18, 10) });
    await refresh();
    expect(router.url).toBe(`/goals/${GOAL_ID}`);
    http()
      .expectOne(LIST)
      .flush(notificationList([{ ...goal, readAt: at(18, 10) }, yesterday]));
    http().expectOne(`/api/goals/${GOAL_ID}`).flush(goalInfo());
    await settle();
    answerGoalParts(goalInfo());
    await refresh();

    root.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click();
    await refresh();
    expect(router.url).toBe('/notifications');
    http()
      .expectOne(LIST)
      .flush(notificationList([{ ...goal, readAt: at(18, 10) }, yesterday]));
    await refresh();
    expect(document.activeElement?.closest('[data-id]')?.getAttribute('data-id')).toBe('a');
  });

  it('leads Back to the page that opened it, also after the way to a target and back', async () => {
    const page = await openSignedIn('/settings', null, me({}, 'en'));
    const { root, refresh } = page;
    const router = TestBed.inject(Router);
    const list = notificationList([{ ...yesterday, target: { goalId: GOAL_ID } }]);
    // The bell of that page reads them first.
    http().expectOne(LIST).flush(list);
    await refresh();
    const back = async () => {
      root.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click();
      await refresh();
    };
    root.querySelector<HTMLButtonElement>('ft-notification-bell button')?.click();
    await refresh();
    http().expectOne(LIST).flush(list);
    await refresh();
    root.querySelector<HTMLButtonElement>('ft-notifications-page button.pn-row')?.click();
    await answerCsrf();
    http()
      .match({ method: 'PATCH' })
      .forEach((request) => request.flush(yesterday));
    await refresh();
    expect(router.url).toBe(`/goals/${GOAL_ID}`);
    // What the goal reads is not part of this test.
    http().match(() => true);
    await back();
    expect(router.url).toBe('/notifications');
    http()
      .match(LIST)
      .forEach((request) => request.flush(list));
    await refresh();
    await back();
    expect(router.url).toBe('/settings');
    http().match(() => true);
  });

  it('leads Back to the start page when it was opened by its address', async () => {
    const { root, refresh } = await open(notificationList([]));
    root.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click();
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/');
    http().match(() => true);
  });
});
