import { TestBed } from '@angular/core/testing';
import { offerInstall, onDevice } from '../../../testing/install';
import { Install, type InstallDevice, installDevice } from './install';
import { InstallPrompt } from './install-prompt';

describe('Install', () => {
  const setup = (device: Partial<InstallDevice> = {}) => {
    TestBed.configureTestingModule({ providers: [onDevice(device)] });
    // The app listens from its first moment, long before a page asks.
    TestBed.inject(InstallPrompt);
  };
  const way = () => TestBed.inject(Install).way();

  it('has no way in a browser that does not offer one', () => {
    setup();
    expect(way()).toBeNull();
  });

  it('uses the prompt of the browser, which FinTrack shows itself, also one from before', () => {
    setup();
    const { event } = offerInstall();
    expect(event.defaultPrevented).toBe(true);
    expect(way()).toBe('prompt');
  });

  it('explains the steps on an iPhone or iPad', () => {
    setup({ ios: true, phone: true });
    expect(way()).toBe('steps');
  });

  it('has nothing to do in the installed app', () => {
    setup({ ios: true, standalone: true });
    offerInstall();
    expect(way()).toBeNull();
  });

  it.each(['accepted', 'dismissed'] as const)('asks once with a prompt: %s', async (answer) => {
    setup();
    const { prompt } = offerInstall(answer);
    await expect(TestBed.inject(Install).ask()).resolves.toBe(answer === 'accepted');
    expect(prompt).toHaveBeenCalledTimes(1);
    // The browser allows no second use; it sends a new prompt if it wants to.
    expect(way()).toBeNull();
    await expect(TestBed.inject(Install).ask()).resolves.toBe(false);
    offerInstall();
    expect(way()).toBe('prompt');
  });

  it('takes a prompt that the browser refuses for a no', async () => {
    setup();
    const { prompt } = offerInstall();
    prompt.mockRejectedValue(new DOMException('no gesture', 'NotAllowedError'));
    await expect(TestBed.inject(Install).ask()).resolves.toBe(false);
  });

  it('forgets the prompt when the app was installed from the menu of the browser', () => {
    setup();
    offerInstall();
    window.dispatchEvent(new Event('appinstalled'));
    expect(way()).toBeNull();
  });
});

describe('installDevice', () => {
  const window = (
    userAgent: string,
    options: { touch?: number; mode?: string; ios?: boolean } = {},
  ) =>
    ({
      navigator: { userAgent, maxTouchPoints: options.touch ?? 0, standalone: options.ios },
      matchMedia: (query: string) => ({ matches: query === `(display-mode: ${options.mode})` }),
    }) as unknown as Window;
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) Version/26.0 Safari/604.1';
  const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/26.0 Safari/605.1.15';
  const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) Chrome/143.0.0.0 Mobile Safari/537.36';

  it.each([
    ['an iPhone', window(IPHONE, { touch: 5 }), { ios: true, phone: true, standalone: false }],
    // An iPad says that it is a Mac; no Mac has a touch screen.
    ['an iPad', window(MAC, { touch: 5 }), { ios: true, phone: true, standalone: false }],
    ['a Mac', window(MAC), { ios: false, phone: false, standalone: false }],
    ['Android', window(ANDROID, { touch: 5 }), { ios: false, phone: true, standalone: false }],
    [
      'the installed app',
      window(ANDROID, { mode: 'standalone' }),
      { ios: false, phone: true, standalone: true },
    ],
    [
      'the installed app on iOS',
      window(IPHONE, { ios: true }),
      { ios: true, phone: true, standalone: true },
    ],
  ])('knows %s', (_, view, device) => {
    expect(installDevice(view)).toEqual(device);
  });
});
