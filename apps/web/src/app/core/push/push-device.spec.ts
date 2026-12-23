import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import { FakePush, OTHER_VAPID_KEY, VAPID_KEY, WITH_PUSH } from '../../../testing/push';
import {
  answerCsrf,
  failWith,
  field,
  http,
  me,
  provideTestApp,
  settle,
  startSession,
} from '../../../testing/test-app';
import { SessionService } from '../auth/session.service';
import { INSTALL_DEVICE } from '../install/install';
import { Connectivity } from '../network/connectivity';
import { PushDevice } from './push-device';
import { PUSH_MARK_KEY } from './push-mark';
import { PUSH_PLATFORM } from './push-platform';

const SUBSCRIPTION = '/api/push/subscription';
const POST = { method: 'POST', url: SUBSCRIPTION };
const DELETE = { method: 'DELETE', url: SUBSCRIPTION };
const OTHER_USER = '99999999-9999-4999-8999-999999999999';

describe('PushDevice', () => {
  let push: FakePush;

  const configure = (...more: unknown[]) =>
    TestBed.configureTestingModule({
      providers: [...provideTestApp(), push.providers, ...(more as [])],
    });
  beforeEach(() => {
    push = new FakePush();
  });
  afterEach(() => http().verify());

  const device = () => TestBed.inject(PushDevice);
  const session = () => TestBed.inject(SessionService);
  const work = async () => {
    TestBed.tick();
    await settle(6);
  };
  const start = async (config = WITH_PUSH, user = me()) => {
    await startSession(config, user);
    device();
    await work();
  };
  const accept = async (request = POST) => {
    await settle(6);
    http().expectOne(request).flush(null);
    await work();
  };
  const lose = async (request = POST) => {
    await settle(6);
    http().expectOne(request).error(new ProgressEvent('error'));
    await work();
  };
  /** Turns it on as the user does. */
  const turnOn = async () => {
    const done = device().turnOn();
    await answerCsrf();
    await accept();
    expect(await done).toBeNull();
    expect(device().state()).toBe('on');
  };
  /** The next start of the app in the same browser. */
  const restart = async (config = WITH_PUSH, user = me()) => {
    TestBed.resetTestingModule();
    configure();
    await start(config, user);
  };
  const signInAs = async (user = me()) => {
    const done = session().signIn('user@example.com', 'my password 123');
    await settle();
    const tokens = http().match('/api/auth/csrf');
    tokens.forEach((token) => token.flush({ csrfToken: 'pre' }));
    await settle();
    http().expectOne('/api/auth/login').flush({ status: 'signedIn' });
    await answerCsrf('new');
    http().expectOne('/api/auth/me').flush(user);
    await done;
    await work();
  };

  describe('turning on', () => {
    beforeEach(() => configure());

    it('asks the browser only then, and registers what it gives', async () => {
      await start();
      expect(device().state()).toBe('off');
      expect(push.ask).not.toHaveBeenCalled();
      expect(push.subscribe).not.toHaveBeenCalled();

      const done = device().turnOn();
      expect(push.ask).toHaveBeenCalledTimes(1);
      expect(device().on()).toBe(true);
      expect(device().busy()).toBe(true);
      await answerCsrf();
      const request = http().expectOne(POST);
      // Without `expirationTime`, which the API refuses.
      expect(request.request.body).toEqual({
        endpoint: 'https://fcm.googleapis.com/fcm/send/1',
        keys: { p256dh: 'p', auth: 'a' },
      });
      request.flush(null);
      expect(await done).toBeNull();
      expect(device().state()).toBe('on');
      expect(device().busy()).toBe(false);
    });

    it('stores nothing that names the user', async () => {
      await start();
      await turnOn();
      expect(push.storage).toHaveLength(1);
      expect(push.storage.getItem(PUSH_MARK_KEY)).toMatch(/^[0-9a-f]{32}\.[0-9a-f]{64}$/);
      expect(push.storage.getItem(PUSH_MARK_KEY)).not.toContain(me().user.id);
    });

    it('says when the browser forbids it', async () => {
      push.answer = 'denied';
      await start();
      expect(await device().turnOn()).toBeNull();
      expect(device().state()).toBe('denied');
      expect(device().on()).toBe(false);
      expect(push.subscribe).not.toHaveBeenCalled();
    });

    it('stays off when the user closes the question', async () => {
      push.answer = 'default';
      await start();
      expect((await device().turnOn())?.key).toBe('notificationSettings.device.notAllowed');
      expect(device().state()).toBe('off');
    });

    it('says when the push service does not give a subscription', async () => {
      push.subscribe.mockRejectedValue(new DOMException('no service', 'AbortError'));
      await start();
      expect((await device().turnOn())?.key).toBe('notificationSettings.device.service');
      expect(device().state()).toBe('off');
      expect(push.storage).toHaveLength(0);
    });

    it('ends the subscription again after a lost answer', async () => {
      await start();
      const done = device().turnOn();
      await answerCsrf();
      await lose();
      // The server may have it: it is told as well, but nothing depends on that.
      await lose(DELETE);
      expect((await done)?.key).toBe('errors.network');
      expect(device().state()).toBe('off');
      expect(push.current).toBeNull();
      expect(push.storage).toHaveLength(0);
    });

    it('ends the subscription of a push service that FinTrack does not send to', async () => {
      await start();
      const done = device().turnOn();
      await answerCsrf();
      failWith(POST, 400, ErrorCode.VALIDATION_FAILED, {
        errors: { endpoint: field('IS_PUSH_ENDPOINT') },
      });
      expect(await done).toBeNull();
      expect(device().state()).toBe('foreign');
      expect(push.current).toBeNull();
      // Coming back to the page does not take the hint away.
      await device().check();
      expect(device().state()).toBe('foreign');
    });

    it('does not work where the device can store nothing', async () => {
      vi.spyOn(push.storage, 'setItem').mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
      });
      await start();
      expect(await device().turnOn()).toBeNull();
      expect(device().state()).toBe('unsupported');
      expect(push.subscribe).not.toHaveBeenCalled();
    });

    it('takes the last wish when the user turns it off meanwhile', async () => {
      await start();
      const on = device().turnOn();
      await answerCsrf();
      const off = device().turnOff();
      expect(device().on()).toBe(false);
      await accept();
      await accept(DELETE);
      expect(await on).toBeNull();
      expect(await off).toBeNull();
      expect(device().state()).toBe('off');
      expect(push.current).toBeNull();
      expect(push.storage).toHaveLength(0);
    });
  });

  describe('turning off', () => {
    beforeEach(() => configure());

    it('ends it in the browser and on the server', async () => {
      await start();
      await turnOn();
      const done = device().turnOff();
      await accept(DELETE);
      expect(await done).toBeNull();
      expect(device().state()).toBe('off');
      expect(push.current).toBeNull();
      expect(push.storage).toHaveLength(0);
    });

    it('is off after a lost answer too, because the browser has ended it', async () => {
      await start();
      await turnOn();
      const done = device().turnOff();
      await lose(DELETE);
      expect(await done).toBeNull();
      expect(device().state()).toBe('off');
    });

    it('leaves it to the server when the browser fails', async () => {
      await start();
      await turnOn();
      push.unsubscribe.mockRejectedValue(new Error('no'));
      const done = device().turnOff();
      await accept(DELETE);
      expect(await done).toBeNull();
      expect(device().state()).toBe('off');
    });

    it('stays on, and says so, when neither does it', async () => {
      await start();
      await turnOn();
      push.unsubscribe.mockRejectedValue(new Error('no'));
      const done = device().turnOff();
      await lose(DELETE);
      expect((await done)?.key).toBe('errors.network');
      expect(device().state()).toBe('on');
      expect(device().unconfirmed()?.key).toBe('errors.network');
      expect(push.storage).toHaveLength(1);
    });
  });

  describe('a session that begins', () => {
    beforeEach(() => configure());

    it('registers the device again at the next start', async () => {
      await start();
      await turnOn();
      await restart();
      expect(device().state()).toBe('on');
      await answerCsrf();
      await accept();
      expect(device().unconfirmed()).toBeNull();
      expect(push.subscribe).toHaveBeenCalledTimes(1);
      // Once per session is enough.
      await device().check();
      http().expectNone(SUBSCRIPTION);
    });

    it('registers it again after D02, although the user is the same', async () => {
      await start();
      await turnOn();
      await signInAs();
      await accept();
      expect(device().state()).toBe('on');
    });

    it('says when the registration got no answer, and tries again once FinTrack is back', async () => {
      await start();
      await turnOn();
      await restart();
      await answerCsrf();
      await lose();
      expect(device().state()).toBe('on');
      expect(device().unconfirmed()?.key).toBe('errors.network');
      const connectivity = TestBed.inject(Connectivity);
      connectivity.lost();
      connectivity.reached();
      await accept();
      expect(device().unconfirmed()).toBeNull();
    });

    it('subscribes anew for another public key', async () => {
      await start();
      await turnOn();
      await restart({ pushEnabled: true, vapidPublicKey: OTHER_VAPID_KEY });
      await answerCsrf();
      const request = http().expectOne(POST);
      expect(request.request.body.endpoint).toBe('https://fcm.googleapis.com/fcm/send/2');
      request.flush(null);
      await work();
      expect(device().state()).toBe('on');
      expect(push.ask).toHaveBeenCalledTimes(1);
    });

    it('subscribes anew when the browser has lost its subscription', async () => {
      await start();
      await turnOn();
      push.current = null;
      await restart();
      await answerCsrf();
      await accept();
      expect(device().state()).toBe('on');
      expect(push.current).not.toBeNull();
    });

    it('is off after the permission was taken away, also when it comes back', async () => {
      await start();
      await turnOn();
      push.permission = 'denied';
      push.current = null;
      await restart();
      expect(device().state()).toBe('denied');
      push.permission = 'granted';
      await device().check();
      expect(device().state()).toBe('off');
      http().expectNone(SUBSCRIPTION);
    });

    it('registers a subscription that the browser has replaced', async () => {
      await start();
      await turnOn();
      push.current = null;
      push.pushSubscriptionChanges.next({});
      await accept();
      expect(device().state()).toBe('on');
    });

    it('does nothing without keys', async () => {
      await start({});
      expect(device().state()).toBe('checking');
      http().expectNone(SUBSCRIPTION);
    });

    it('reads the configuration again when the keys are gone meanwhile', async () => {
      await start();
      await turnOn();
      await restart();
      await answerCsrf();
      failWith(POST, 409, ErrorCode.PUSH_DISABLED);
      await settle();
      http()
        .expectOne('/api/config')
        .flush({ ...session().config(), pushEnabled: false, vapidPublicKey: null });
      await settle();
      expect(session().config()?.pushEnabled).toBe(false);
    });
  });

  describe('a shared browser', () => {
    beforeEach(() => configure());

    it('ends the messages at once when the user signs out, before the answer', async () => {
      await start();
      await turnOn();
      const done = session().signOut();
      expect(push.storage).toHaveLength(0);
      await settle();
      expect(push.current).toBeNull();
      http().expectOne('/api/auth/logout').flush(null);
      await done;
    });

    it('does not wait for the browser when the user signs out', async () => {
      await start();
      await turnOn();
      push.unsubscribe.mockReturnValue(new Promise(() => undefined));
      const done = session().signOut();
      await settle();
      http().expectOne('/api/auth/logout').flush(null);
      await done;
      expect(session().user()).toBeNull();
    });

    it('ends what is left when the app was closed while signing out', async () => {
      await start();
      await turnOn();
      push.storage.clear();
      await restart();
      expect(push.current).toBeNull();
      expect(device().state()).toBe('off');
      http().expectNone(SUBSCRIPTION);
    });

    it('is off for another person after an expired session, and nothing is registered', async () => {
      await start();
      await turnOn();
      await restart(WITH_PUSH, me({ id: OTHER_USER }));
      expect(device().state()).toBe('off');
      expect(push.current).toBeNull();
      expect(push.storage).toHaveLength(0);
      http().expectNone(SUBSCRIPTION);
    });

    it('is off for another person who takes over in the open app', async () => {
      await start();
      await turnOn();
      await signInAs(me({ id: OTHER_USER }));
      expect(device().state()).toBe('off');
      expect(push.current).toBeNull();
      http().expectNone(SUBSCRIPTION);
    });

    it('leaves the device of the new person alone in a tab that is behind', async () => {
      await start();
      await turnOn();
      push.storage.setItem(PUSH_MARK_KEY, 'salt.of-somebody-else');
      await device().check();
      expect(device().state()).toBe('off');
      expect(push.current).not.toBeNull();
      expect(push.storage).toHaveLength(1);
    });
  });

  it('shows what the browser has when FinTrack cannot be reached', async () => {
    configure();
    await start();
    await turnOn();
    TestBed.inject(Connectivity).lost();
    await device().check();
    expect(device().state()).toBe('on');
  });

  it.each([
    ['a browser without Web Push', { ios: false, standalone: false }, 'unsupported'],
    ['Safari on an iPhone', { ios: true, standalone: false }, 'install'],
    ['an old iPhone in the installed app', { ios: true, standalone: true }, 'unsupported'],
  ])('knows %s', async (_, browser, state) => {
    configure(
      { provide: PUSH_PLATFORM, useValue: null },
      { provide: INSTALL_DEVICE, useValue: { ...browser, phone: browser.ios } },
    );
    await start();
    expect(device().state()).toBe(state);
    expect(await device().turnOn()).toBeNull();
  });

  it('uses the key of the server', async () => {
    configure();
    await start();
    await turnOn();
    const options = push.subscribe.mock.calls[0]?.[0];
    const key = options?.applicationServerKey as Uint8Array;
    expect(options?.userVisibleOnly).toBe(true);
    expect(
      btoa(String.fromCharCode(...key))
        .replaceAll('+', '-')
        .replaceAll('/', '_'),
    ).toContain(VAPID_KEY.slice(0, 80));
  });
});
