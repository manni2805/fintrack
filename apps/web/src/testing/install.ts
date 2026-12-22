import type { ValueProvider } from '@angular/core';
import { INSTALL_DEVICE, type InstallDevice } from '../app/core/install/install';

/** A device for the installation (B28); a desktop browser in a tab unless told otherwise. */
export const onDevice = (device: Partial<InstallDevice> = {}): ValueProvider => ({
  provide: INSTALL_DEVICE,
  useValue: { standalone: false, ios: false, phone: false, ...device } satisfies InstallDevice,
});

/** Chromium offers the installation; `answer` is what the user chooses in its dialog. */
export function offerInstall(answer: 'accepted' | 'dismissed' = 'accepted') {
  const prompt = vi.fn(() => Promise.resolve({ outcome: answer }));
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt });
  window.dispatchEvent(event);
  return { event, prompt };
}
