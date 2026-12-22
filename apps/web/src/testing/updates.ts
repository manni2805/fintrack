import type { Provider } from '@angular/core';
import { SwUpdate, type UnrecoverableStateEvent, type VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { RELOAD } from '../app/core/update/app-update';

/** The service worker as `SwUpdate` shows it, and the reload of the page. Used by specs only. */
export class FakeUpdates {
  isEnabled = true;
  readonly versionUpdates = new Subject<VersionEvent>();
  readonly unrecoverable = new Subject<UnrecoverableStateEvent>();
  readonly checkForUpdate = vi.fn(() => Promise.resolve(false));
  readonly reload = vi.fn();

  readonly providers: Provider[] = [
    { provide: SwUpdate, useValue: this },
    { provide: RELOAD, useValue: this.reload },
  ];

  /** A new version was downloaded. */
  ready(): void {
    this.versionUpdates.next({
      type: 'VERSION_READY',
      currentVersion: { hash: 'old' },
      latestVersion: { hash: 'new' },
    });
  }

  /** The files of the running version are gone from the device and from the server. */
  break(): void {
    this.unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'gone' });
  }
}
