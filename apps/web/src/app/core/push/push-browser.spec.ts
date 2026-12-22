import { TestBed } from '@angular/core/testing';
import { FakePush, OTHER_VAPID_KEY, VAPID_KEY } from '../../../testing/push';
import { me, provideTestApp, settle } from '../../../testing/test-app';
import { SessionService } from '../auth/session.service';
import { PushBrowser, hasKey } from './push-browser';
import { PUSH_MARK_KEY } from './push-mark';
import { PUSH_PLATFORM } from './push-platform';

const USER = me().user.id;

describe('PushBrowser', () => {
  let push: FakePush;
  const browser = () => TestBed.inject(PushBrowser);

  beforeEach(() => {
    push = new FakePush();
    TestBed.configureTestingModule({ providers: [...provideTestApp(), push.providers] });
  });

  it('recognises the person who turned it on, and nobody else', async () => {
    const { mark } = browser();
    expect(await mark.owner(USER)).toBe('nobody');
    mark.write(await mark.make(USER));
    expect(await mark.owner(USER)).toBe('me');
    expect(await mark.owner(`${USER}0`)).toBe('other');
    push.storage.setItem(PUSH_MARK_KEY, 'something else');
    expect(await mark.owner(USER)).toBe('other');
  });

  it('gives the same person another mark each time', async () => {
    const { mark } = browser();
    expect(await mark.make(USER)).not.toBe(await mark.make(USER));
  });

  it('subscribes with the key of the server', async () => {
    const subscription = await browser().subscribe(VAPID_KEY);
    expect(push.subscribe.mock.calls[0]?.[0]?.userVisibleOnly).toBe(true);
    expect(hasKey(subscription, VAPID_KEY)).toBe(true);
    expect(hasKey(subscription, OTHER_VAPID_KEY)).toBe(false);
  });

  it('releases the browser at once and makes what runs out of date', async () => {
    const { mark } = browser();
    await browser().subscribe(VAPID_KEY);
    mark.write(await mark.make(USER));
    const before = browser().turn;
    browser().release();
    expect(mark.read()).toBeNull();
    expect(browser().turn).not.toBe(before);
    await settle();
    expect(push.current).toBeNull();
  });

  it('is released by signing out, before the answer of the server', () => {
    const release = vi.spyOn(browser(), 'release');
    void TestBed.inject(SessionService).signOut();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('has nothing to end where there is no Web Push', async () => {
    TestBed.overrideProvider(PUSH_PLATFORM, { useValue: null });
    await expect(browser().unsubscribe()).resolves.toBeUndefined();
    await expect(browser().subscribe(VAPID_KEY)).rejects.toMatchObject({ reason: 'notReady' });
  });
});
