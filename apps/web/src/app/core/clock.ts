import { InjectionToken } from '@angular/core';

/** The current time. Tests replace it to pin "today". */
export const CLOCK = new InjectionToken<() => Date>('CLOCK', {
  providedIn: 'root',
  factory: () => () => new Date(),
});
