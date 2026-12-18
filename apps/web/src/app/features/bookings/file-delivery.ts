import { DOCUMENT, Injectable, InjectionToken, inject } from '@angular/core';

/**
 * Whether the device is a phone or a tablet: its main pointer is a finger. `false` where the
 * browser cannot tell.
 */
export const COARSE_POINTER = new InjectionToken<boolean>('COARSE_POINTER', {
  providedIn: 'root',
  factory: () => inject(DOCUMENT).defaultView?.matchMedia?.('(pointer: coarse)').matches ?? false,
});

/**
 * The download link keeps its object URL this long; some browsers read the file only after the
 * click has returned.
 */
const REVOKE_AFTER_MS = 30_000;

/** How the file ended: in the share sheet, saved as a download, or the user closed the share sheet. */
export type Delivery = 'shared' | 'saved' | 'cancelled';

/**
 * Hands a file that the app has fetched over to the user (B11): on a phone or tablet whose browser
 * can share it, the system share sheet; otherwise a download under the file's name, by a temporary
 * `<a download>` with an object URL. A download link needs no `blob:` in the CSP.
 */
@Injectable({ providedIn: 'root' })
export class FileDelivery {
  private readonly document = inject(DOCUMENT);
  private readonly coarse = inject(COARSE_POINTER);

  /** Whether a file of this media type goes to the share sheet: the button then says “Share”. */
  shares(type: string): boolean {
    return this.canShare(new File([], 'file', { type }));
  }

  async deliver(file: File): Promise<Delivery> {
    if (this.canShare(file)) {
      try {
        await this.document.defaultView?.navigator.share({ files: [file] });
        return 'shared';
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
        // E.g. `NotAllowedError`: the tap that asked for it was too long ago. Saved instead.
      }
    }
    this.save(file);
    return 'saved';
  }

  private canShare(file: File): boolean {
    const navigator = this.document.defaultView?.navigator;
    if (!this.coarse || typeof navigator?.canShare !== 'function') return false;
    try {
      return navigator.canShare({ files: [file] });
    } catch {
      return false;
    }
  }

  private save(file: File): void {
    const url = URL.createObjectURL(file);
    const link = this.document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.hidden = true;
    this.document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
  }
}
