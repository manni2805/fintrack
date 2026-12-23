import type { EnvironmentProviders } from '@angular/core';
import { type Routes, provideRouter, withRouterConfig } from '@angular/router';

/**
 * The router with the settings of FinTrack. A page may refuse to be left (`mayLeaveGuard`). After the
 * Back of the browser the router then goes forward again to the entry it came from (`computed`). By
 * default it would only write the address of the page over the entry before: the next Back would skip
 * a page, or leave FinTrack without asking.
 */
export const provideAppRouter = (routes: Routes): EnvironmentProviders =>
  provideRouter(routes, withRouterConfig({ canceledNavigationResolution: 'computed' }));
