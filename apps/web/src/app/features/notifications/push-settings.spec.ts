import { TestBed } from '@angular/core/testing';
import { ErrorCode } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import { onDevice } from '../../../testing/install';
import { loadPages } from '../../../testing/load-pages';
import { withoutLoadingStates } from '../../../testing/loading-states';
import { preferencesWith } from '../../../testing/notifications';
import { FakePush, WITH_PUSH } from '../../../testing/push';
import {
  answerCsrf,
  button,
  click,
  failWith,
  field,
  focused,
  http,
  me,
  openSignedIn,
  provideTestApp,
  settle,
  textOf,
} from '../../../testing/test-app';
import { SessionService } from '../../core/auth/session.service';
import type { InstallDevice } from '../../core/install/install';
import { PUSH_PLATFORM } from '../../core/push/push-platform';
import { routes } from '../../app.routes';

const PREFERENCES = '/api/me/preferences';
const SUBSCRIPTION = '/api/push/subscription';
const POST = { method: 'POST', url: SUBSCRIPTION };
const TEST = '/api/notifications/test';
const DEVICE = 'Notifications on this device';

describe('S19 with Web Push', () => {
  loadPages(routes, 'settings/notifications');
  withoutLoadingStates();

  let push: FakePush;

  const setup = (platform: 'able' | 'unable' = 'able', device: Partial<InstallDevice> = {}) => {
    TestBed.configureTestingModule({
      providers: [
        ...provideTestApp({ routes, pageViews: 'backend' }),
        push.providers,
        onDevice(device),
        platform === 'unable' ? { provide: PUSH_PLATFORM, useValue: null } : [],
      ],
    });
  };
  beforeEach(() => {
    push = new FakePush();
  });
  afterEach(() => http().verify());

  async function open(config = WITH_PUSH, lang: 'de' | 'en' = 'en') {
    const page = await openSignedIn(
      '/settings/notifications',
      null,
      me({}, lang),
      undefined,
      config,
    );
    http().expectOne({ method: 'GET', url: PREFERENCES }).flush(preferencesWith());
    await page.refresh();
    await page.refresh();
    return page;
  }
  const row = (root: HTMLElement) => root.querySelector('ft-device-notifications pn-list-row');
  const control = (root: HTMLElement) =>
    root.querySelector<HTMLButtonElement>('ft-device-notifications button[role="switch"]');
  const banner = (root: HTMLElement) => root.querySelector('ft-device-notifications pn-banner');
  const isOn = (root: HTMLElement) => control(root)?.getAttribute('aria-checked');
  const toasts = () => vi.spyOn(TestBed.inject(PnToast), 'show');

  it('stays as it was without keys', async () => {
    setup();
    const { root } = await open({});
    expect(root.querySelector('ft-device-notifications')).toBeNull();
    expect(root.querySelector('pn-radio-group')).toBeNull();
    expect(root.querySelector('ft-push-test')).toBeNull();
    expect(root.querySelectorAll('section')).toHaveLength(4);
  });

  it('starts with this device, and asks nothing before the tap', async () => {
    setup();
    const { root, refresh } = await open();
    expect(root.querySelector('.ft-page')?.firstElementChild?.tagName).toBe(
      'FT-DEVICE-NOTIFICATIONS',
    );
    expect(control(root)?.getAttribute('aria-label')).toBe(DEVICE);
    // The switch keeps its place beside the text.
    expect(row(root)?.classList).not.toContain('ft-long-value-row');
    expect(isOn(root)).toBe('false');
    expect(push.ask).not.toHaveBeenCalled();

    control(root)?.click();
    expect(push.ask).toHaveBeenCalledTimes(1);
    await answerCsrf();
    http().expectOne(POST).flush(null);
    await refresh();
    await refresh();
    expect(isOn(root)).toBe('true');
    expect(banner(root)).toBeNull();
  });

  it('is in German as well', async () => {
    setup();
    const { root } = await open(WITH_PUSH, 'de');
    expect(control(root)?.getAttribute('aria-label')).toBe('Mitteilungen auf diesem Gerät');
    expect(button(root, 'Test-Mitteilung senden')).toBeDefined();
  });

  it('turns the switch back when it fails, says why and keeps the focus', async () => {
    setup();
    const { root, refresh } = await open();
    const shown = toasts();
    control(root)?.focus();
    control(root)?.click();
    await answerCsrf();
    failWith(POST, 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    await refresh();
    expect(isOn(root)).toBe('false');
    expect(shown.mock.calls[0]?.[0]).toMatch(/^Not turned on: /);
    expect(shown.mock.calls[0]?.[1]).toEqual({ tone: 'danger' });
    expect(focused()).toBe(DEVICE);
  });

  it('has no switch while the browser forbids it, and says what helps', async () => {
    push.answer = 'denied';
    setup();
    const { root, refresh } = await open();
    control(root)?.focus();
    control(root)?.click();
    await refresh();
    await refresh();
    expect(control(root)).toBeNull();
    expect(textOf(row(root))).toContain('Blocked');
    expect(textOf(banner(root))).toContain('Allow notifications for FinTrack');
    // The switch is gone, so the title has the focus.
    expect(focused()).toBe('Notifications');

    push.permission = 'granted';
    document.dispatchEvent(new Event('visibilitychange'));
    await refresh();
    await refresh();
    expect(isOn(root)).toBe('false');
    expect(banner(root)).toBeNull();
  });

  it('says that the browser cannot do it', async () => {
    setup('unable');
    const { root } = await open();
    expect(control(root)).toBeNull();
    expect(textOf(row(root))).toContain('Not possible');
    expect(textOf(banner(root))).toContain('Notifications are not possible here');
    expect(banner(root)?.querySelector('button')).toBeNull();
  });

  it('leads an iPhone to the Home Screen first', async () => {
    setup('unable', { ios: true, phone: true });
    const { root } = await open();
    expect(control(root)).toBeNull();
    expect(textOf(banner(root))).toContain('Add FinTrack to your Home Screen first');
    // Nothing is cut on a small phone: the value makes room for the subtitle, which wraps.
    expect(row(root)?.classList).toContain('ft-long-value-row');
    expect(row(root)?.classList).toContain('ft-row-sub-wrap');
    click(root, 'Show how');
    await vi.waitFor(() =>
      expect(textOf(document.querySelector('.pn-layer .pn-sheet'))).toContain('Install FinTrack'),
    );
    TestBed.inject(SessionService).endLocally();
    await vi.waitFor(() => expect(document.querySelector('.pn-layer .pn-sheet')).toBeNull());
  });

  it('names a push service that FinTrack does not send to', async () => {
    setup();
    const { root, refresh } = await open();
    control(root)?.click();
    await answerCsrf();
    failWith(POST, 400, ErrorCode.VALIDATION_FAILED, {
      errors: { endpoint: field('IS_PUSH_ENDPOINT') },
    });
    await refresh();
    await refresh();
    expect(isOn(root)).toBe('false');
    expect(textOf(banner(root))).toContain('This browser is not supported');
  });

  it('says when FinTrack could not register the device again, and retries', async () => {
    setup();
    const { root, refresh } = await open();
    control(root)?.click();
    await answerCsrf();
    http().expectOne(POST).flush(null);
    await refresh();
    // Something else than before: the browser has replaced its subscription.
    push.current = null;
    push.pushSubscriptionChanges.next({});
    await settle();
    failWith(POST, 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    await refresh();
    expect(isOn(root)).toBe('true');
    expect(textOf(banner(root))).toContain('Notifications may not arrive');
    click(root, 'Try again');
    await settle();
    http().expectOne(POST).flush(null);
    await refresh();
    await refresh();
    expect(banner(root)).toBeNull();
  });

  it('has one banner offline, and nothing can be changed', async () => {
    setup('unable');
    const { root, refresh } = await open();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await refresh();
    expect(root.querySelectorAll('pn-banner')).toHaveLength(1);
    expect(textOf(root.querySelector('pn-banner'))).toContain('You are offline');
    const radios = [...root.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.every((radio) => radio.disabled)).toBe(true);
    expect(button(root, 'Send test notification')?.disabled).toBe(true);
  });

  describe('lock screen', () => {
    const radio = (root: HTMLElement, label: string) =>
      [...root.querySelectorAll('pn-radio-group label')]
        .find((option) => textOf(option).startsWith(label))
        ?.querySelector('input');

    it('starts without amounts and saves another choice at once', async () => {
      setup();
      const { root, refresh } = await open();
      expect(radio(root, 'Without amounts')?.checked).toBe(true);
      radio(root, 'Only “New notification”')?.click();
      await answerCsrf();
      const patch = http().expectOne({ method: 'PATCH', url: PREFERENCES });
      expect(patch.request.body).toEqual({ notifications: { lockScreen: 'minimal' } });
      patch.flush(preferencesWith({ lockScreen: 'minimal' }));
      await refresh();
      expect(radio(root, 'Only “New notification”')?.checked).toBe(true);
    });

    it('goes back when it is not saved', async () => {
      setup();
      const { root, refresh } = await open();
      const shown = toasts();
      radio(root, 'Full')?.click();
      await answerCsrf();
      failWith({ method: 'PATCH', url: PREFERENCES }, 500, ErrorCode.INTERNAL_ERROR);
      await refresh();
      expect(radio(root, 'Without amounts')?.checked).toBe(true);
      expect(shown.mock.calls[0]?.[0]).toMatch(/^Not saved: /);
    });
  });

  describe('test notification', () => {
    const send = async (answer: () => void) => {
      setup();
      const { root, refresh } = await open();
      const shown = toasts();
      click(root, 'Send test notification');
      await answerCsrf();
      answer();
      await refresh();
      return shown.mock.calls[0];
    };

    it.each([
      [{ devices: 1, accepted: 1 }, 'success', 'Sent. The test notification will arrive'],
      [{ devices: 3, accepted: 3 }, 'success', 'Sent to all 3 devices.'],
      [{ devices: 3, accepted: 2 }, 'warning', 'Reached 2 of 3 devices.'],
      [{ devices: 1, accepted: 0 }, 'danger', 'Your device was not reached.'],
      [{ devices: 0, accepted: 0 }, 'info', 'Nothing sent'],
    ])('says what came of it: %o', async (answer, tone, text) => {
      const shown = await send(() => http().expectOne(TEST).flush(answer));
      expect(shown?.[0]).toContain(text);
      expect(shown?.[1]).toEqual({ tone });
    });

    it('says how long to wait after too many', async () => {
      const shown = await send(() =>
        failWith(TEST, 429, ErrorCode.RATE_LIMITED, { headers: { 'Retry-After': '600' } }),
      );
      expect(shown?.[0]).toContain('10 minutes');
      expect(shown?.[1]).toEqual({ tone: 'danger' });
    });
  });
});
