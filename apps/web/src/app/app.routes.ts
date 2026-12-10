import type { Routes } from '@angular/router';
import { signedInGuard, signedOutGuard } from './core/auth/guards';

/**
 * Routes of the web app. Each page brings its route; the guards of `core/auth/guards.ts` decide
 * who may open it (start-up flow: setup, signed out, signed in, unavailable).
 */
export const routes: Routes = [
  {
    path: 'welcome',
    canActivate: [signedOutGuard],
    loadComponent: () => import('./features/auth/welcome-page').then((m) => m.WelcomePage),
  },
  {
    path: 'login',
    canActivate: [signedOutGuard],
    loadComponent: () => import('./features/auth/sign-in-page').then((m) => m.SignInPage),
  },
  {
    path: 'forgot-password',
    canActivate: [signedOutGuard],
    loadComponent: () =>
      import('./features/auth/forgot-password-page').then((m) => m.ForgotPasswordPage),
  },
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
