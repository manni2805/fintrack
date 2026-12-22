import { inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Connectivity } from './connectivity';

/**
 * Runs `read` when FinTrack can be reached again after it could not: what the page shows may come from
 * the device (ADR 0028). Call it where `inject()` works; it ends with the page or service.
 */
export function readAgain(read: () => void): void {
  inject(Connectivity).returned.pipe(takeUntilDestroyed()).subscribe(read);
}
