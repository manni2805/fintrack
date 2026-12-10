import type { Routes } from '@angular/router';

/**
 * Routes of the web app. Each page brings its route; the guards of `core/auth/guards.ts` decide
 * who may open it (start-up flow: setup, signed out, signed in, unavailable).
 */
export const routes: Routes = [
  {
    path: 'unavailable',
    loadComponent: () => import('./features/auth/unavailable-page').then((m) => m.UnavailablePage),
  },
];
