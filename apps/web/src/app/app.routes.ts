import type { Routes } from '@angular/router';
import { signedInGuard } from './core/auth/guards';

/**
 * Routes of the web app. Each page brings its route; the guards of `core/auth/guards.ts` decide
 * who may open it (start-up flow: setup, signed out, signed in, unavailable).
 */
export const routes: Routes = [
  {
    path: 'unavailable',
    loadComponent: () => import('./features/auth/unavailable-page').then((m) => m.UnavailablePage),
  },
  {
    path: '',
    canActivate: [signedInGuard],
    loadComponent: () => import('./features/shell/shell').then((m) => m.Shell),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'more' },
      {
        path: 'more',
        loadComponent: () => import('./features/more/more-page').then((m) => m.MorePage),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
