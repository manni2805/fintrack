import { TestBed } from '@angular/core/testing';
import { SwPush } from '@angular/service-worker';
import { ErrorCode } from '@fintrack/shared';
import {
  PRIVATE_ID,
  SHARED_ID,
  answerSwitch,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import {
  NOTIFICATION_ID,
  notificationInfo,
  notificationList,
} from '../../../testing/notifications';
import { FakePush } from '../../../testing/push';
import {
  answerCsrf,
  failWith,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
} from '../../../testing/test-app';
import { ForegroundRefresh } from '../auth/foreground-refresh';
import { Connectivity } from '../network/connectivity';
import { SessionService } from '../auth/session.service';
import { CLOCK } from '../clock';
import { HouseholdsService } from '../households/households.service';
import { NotificationsService } from './notifications.service';

const LIST = '/api/notifications';
const MINUTE = 60_000;
const OTHER = '99999999-9999-4999-8999-999999999999';

describe('NotificationsService', () => {
  let now: number;
  let visibility: DocumentVisibilityState;
  let push: FakePush;

  beforeEach(() => {
    now = new Date(2026, 11, 18, 9).getTime();
    visibility = 'visible';
    push = new FakePush();
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ notifications: 'backend' }),
        { provide: SwPush, useValue: push },
        { provide: CLOCK, useFactory: () => () => new Date(now) },
      ],
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  const service = () => TestBed.inject(NotificationsService);
  /** Signs in and lets the service read the list it reads at the start of a session. */
  const started = async (list = notificationList()) => {
    await startSession({}, me());
    service();
    await settle();
    http().expectOne({ method: 'GET', url: LIST }).flush(list);
    await settle();
  };

  it('reads the notifications and the unread count at the start of a session', async () => {
    await started(notificationList([notificationInfo()], 1));
    expect(service().items()).toEqual([notificationInfo()]);
    expect(service().unreadCount()).toBe(1);
  });

  it('reads nothing while nobody is signed in', async () => {
    await startSession({}, null);
    service();
    await settle();
    http().expectNone(LIST);
    expect(service().items()).toBeNull();
    expect(service().unreadCount()).toBe(0);
  });

  it('reads them again after a switch of the household', async () => {
    const both = [privateSummary(), sharedSummary()];
    await startSession({}, withHouseholds(me(), both, PRIVATE_ID));
    service();
    await settle();
    http().expectOne(LIST).flush(notificationList());
    const switching = TestBed.inject(HouseholdsService).switchTo(SHARED_ID);
    await answerCsrf();
    await answerSwitch(withHouseholds(me(), both, SHARED_ID));
    await switching;
    await settle();
    http().expectOne(LIST).flush(notificationList([], 0));
    await settle();
    expect(service().unreadCount()).toBe(0);
  });

  it('reads them again when the app returns to the foreground, as often as the rights', async () => {
    await started();
    TestBed.inject(ForegroundRefresh);
    now += 4 * MINUTE;
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    http().expectNone(LIST);
    now += MINUTE;
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    http().expectOne('/api/auth/me').flush(me());
    http().expectOne(LIST).flush(notificationList([], 0));
    await settle();
    expect(service().unreadCount()).toBe(0);
  });

  it.each([
    ['of FinTrack', { notification: { title: 'New', data: { id: NOTIFICATION_ID } } }],
    ['that it does not know', { something: 'else' }],
    ['without anything', null],
  ])('reads them again when a Web Push arrives %s', async (_, message) => {
    await started();
    push.messages.next(message as object);
    http().expectOne(LIST).flush(notificationList([], 0));
    await settle();
    expect(service().unreadCount()).toBe(0);
  });

  it('reads nothing for a Web Push without a connection or a user', async () => {
    await started();
    const connectivity = TestBed.inject(Connectivity);
    connectivity.lost();
    push.messages.next({});
    http().expectNone(LIST);
    TestBed.inject(SessionService).endLocally();
    push.messages.next({});
    http().expectNone(LIST);
  });

  it('keeps what it has when reading again fails, and says why', async () => {
    await started();
    const again = service().load();
    failWith(LIST, 500, ErrorCode.INTERNAL_ERROR);
    const error = await again;
    expect(error?.status).toBe(500);
    expect(service().error()).toBe(error);
    expect(service().items()).toEqual([notificationInfo()]);
  });

  it('shows only the answer of the last read', async () => {
    await started();
    const first = service().load();
    const second = service().load();
    const [older, newer] = http().match(LIST);
    newer?.flush(notificationList([], 0));
    older?.flush(notificationList());
    await Promise.all([first, second]);
    expect(service().items()).toEqual([]);
  });

  it('lets a quiet read join a read on its way', async () => {
    await started();
    const loading = service().load();
    const joining = service().refresh();
    http().expectOne(LIST).flush(notificationList([], 0));
    await Promise.all([loading, joining]);
    expect(service().unreadCount()).toBe(0);
  });

  it('forgets everything when the session ends', async () => {
    await started();
    TestBed.inject(SessionService).endLocally();
    await settle();
    expect(service().items()).toBeNull();
    expect(service().unreadCount()).toBe(0);
  });

  it('marks one as read and reads the count again', async () => {
    await started();
    const marking = service().markRead(NOTIFICATION_ID);
    await answerCsrf();
    const patch = http().expectOne({ method: 'PATCH', url: `${LIST}/${NOTIFICATION_ID}` });
    expect(patch.request.body).toEqual({ read: true });
    const read = notificationInfo({ readAt: '2026-12-18T08:00:00.000Z' });
    patch.flush(read);
    expect(await marking).toBe('read');
    expect(service().items()).toEqual([read]);
    expect(service().unreadCount()).toBe(0);
    await settle();
    http()
      .expectOne(LIST)
      .flush(notificationList([read], 0));
    await settle();
  });

  it('says when a notification is gone, drops it and reads the list again', async () => {
    await started();
    const marking = service().markRead(NOTIFICATION_ID);
    await answerCsrf();
    failWith(`${LIST}/${NOTIFICATION_ID}`, 404, ErrorCode.NOT_FOUND);
    expect(await marking).toBe('gone');
    expect(service().items()).toEqual([]);
    await settle();
    http().expectOne(LIST).flush(notificationList([], 0));
    await settle();
  });

  it('throws any other failure of marking one as read', async () => {
    await started();
    const marking = service().markRead(NOTIFICATION_ID);
    await answerCsrf();
    failWith(`${LIST}/${NOTIFICATION_ID}`, 500, ErrorCode.INTERNAL_ERROR);
    await expect(marking).rejects.toMatchObject({ status: 500 });
    expect(service().unreadCount()).toBe(1);
  });

  it('marks all as read, then reads the list again', async () => {
    const other = notificationInfo({ id: OTHER, kind: 'goalReached' });
    await started(notificationList([notificationInfo(), other]));
    const marking = service().markAllRead();
    await answerCsrf();
    http()
      .expectOne({ method: 'POST', url: `${LIST}/read-all` })
      .flush(null, { status: 204, statusText: 'No Content' });
    await marking;
    expect(service().unreadCount()).toBe(0);
    expect(
      service()
        .items()
        ?.every((item) => item.readAt !== null),
    ).toBe(true);
    await settle();
    http().expectOne(LIST).flush(notificationList([], 0));
    await settle();
  });

  it('drops a list that was read before marking all as read', async () => {
    await started();
    const reading = service().load();
    const marking = service().markAllRead();
    await answerCsrf();
    const stale = http().expectOne({ method: 'GET', url: LIST });
    http().expectOne(`${LIST}/read-all`).flush(null, { status: 204, statusText: 'No Content' });
    await marking;
    stale.flush(notificationList());
    await reading;
    expect(service().unreadCount()).toBe(0);
    await settle();
    http().expectOne(LIST).flush(notificationList([], 0));
    await settle();
  });
});
