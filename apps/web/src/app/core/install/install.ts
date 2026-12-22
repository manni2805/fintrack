import { DOCUMENT, Injectable, InjectionToken, computed, inject } from '@angular/core';
import { InstallPrompt } from './install-prompt';

export interface InstallDevice {
  /** This is the installed app already. */
  standalone: boolean;
  /** An iPhone or iPad: installing works by hand only, from the Share menu. */
  ios: boolean;
  /** A phone or tablet, where the app gets a place on the home screen. */
  phone: boolean;
}

/** Reads the device from the browser. */
export function installDevice(window: Window): InstallDevice {
  const { navigator } = window;
  const { userAgent, maxTouchPoints } = navigator;
  // An iPad says that it is a Mac; no Mac has a touch screen.
  const ios =
    /iPhone|iPad|iPod/.test(userAgent) || (userAgent.includes('Macintosh') && maxTouchPoints > 1);
  return {
    standalone:
      window.matchMedia('(display-mode: standalone)').matches ||
      // Safari on iOS only.
      (navigator as Navigator & { standalone?: boolean }).standalone === true,
    ios,
    phone: ios || userAgent.includes('Android'),
  };
}

export const INSTALL_DEVICE = new InjectionToken<InstallDevice>('INSTALL_DEVICE', {
  providedIn: 'root',
  factory: () => {
    const window = inject(DOCUMENT).defaultView;
    return window?.matchMedia
      ? installDevice(window)
      : { standalone: false, ios: false, phone: false };
  },
});

/** How this browser installs FinTrack: with its dialog, or by hand with the steps of iOS. */
export type InstallWay = 'prompt' | 'steps';

/** Whether and how FinTrack can be installed here (B28, S16). */
@Injectable({ providedIn: 'root' })
export class Install {
  private readonly prompt = inject(InstallPrompt);
  readonly device = inject(INSTALL_DEVICE);

  /** `null` in the installed app and in a browser that has no way: nothing may offer it then. */
  readonly way = computed<InstallWay | null>(() => {
    if (this.device.standalone) return null;
    if (this.prompt.available()) return 'prompt';
    return this.device.ios ? 'steps' : null;
  });

  /** Opens the dialog of the browser; call it directly in a click. Resolves whether the user agreed. */
  async ask(): Promise<boolean> {
    const event = this.prompt.take();
    if (!event) return false;
    try {
      return (await event.prompt()).outcome === 'accepted';
    } catch {
      return false;
    }
  }
}
