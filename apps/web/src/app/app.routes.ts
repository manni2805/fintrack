import type { Routes } from '@angular/router';
import {
  instanceReadyGuard,
  pendingStepGuard,
  setupDoneGuard,
  setupGuard,
  signedInGuard,
  signedOutGuard,
} from './core/auth/guards';
import { mayLeaveGuard } from './core/routing/may-leave.guard';

/**
 * Routes of the web app. Each page brings its route; the guards of `core/auth/guards.ts` decide
 * who may open it (start-up flow: setup, signed out, signed in, unavailable).
 */
export const routes: Routes = [
  {
    path: 'setup',
    canActivate: [setupGuard],
    loadComponent: () => import('./features/auth/setup-page').then((m) => m.SetupPage),
  },
  {
    path: 'setup/done',
    canActivate: [setupDoneGuard],
    loadComponent: () => import('./features/auth/setup-done-page').then((m) => m.SetupDonePage),
  },
  {
    path: 'welcome',
    canActivate: [signedOutGuard],
    loadComponent: () => import('./features/auth/welcome-page').then((m) => m.WelcomePage),
  },
  {
    path: 'register',
    canActivate: [signedOutGuard],
    loadComponent: () => import('./features/auth/sign-up-page').then((m) => m.SignUpPage),
  },
  {
    path: 'login',
    canActivate: [signedOutGuard],
    loadComponent: () => import('./features/auth/sign-in-page').then((m) => m.SignInPage),
  },
  {
    path: 'login/code',
    canActivate: [pendingStepGuard('mfaRequired')],
    loadComponent: () => import('./features/auth/enter-code-page').then((m) => m.EnterCodePage),
  },
  {
    path: 'login/two-factor',
    canActivate: [pendingStepGuard('mfaEnrolmentRequired')],
    canDeactivate: [mayLeaveGuard],
    loadComponent: () => import('./features/auth/required-mfa-page').then((m) => m.RequiredMfaPage),
  },
  {
    path: 'forgot-password',
    canActivate: [signedOutGuard],
    loadComponent: () =>
      import('./features/auth/forgot-password-page').then((m) => m.ForgotPasswordPage),
  },
  {
    path: 'reset-password',
    canActivate: [instanceReadyGuard],
    loadComponent: () =>
      import('./features/auth/reset-password-page').then((m) => m.ResetPasswordPage),
  },
  {
    path: 'invitation',
    canActivate: [instanceReadyGuard],
    loadComponent: () => import('./features/auth/invitation-page').then((m) => m.InvitationPage),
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
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () =>
          import('./features/overview/overview-page').then((m) => m.OverviewPage),
      },
      {
        path: 'goals',
        loadComponent: () => import('./features/goals/goals-page').then((m) => m.GoalsPage),
      },
      {
        path: 'goals/:id',
        loadComponent: () => import('./features/goals/goal-page').then((m) => m.GoalPage),
      },
      {
        path: 'goals/:id/transactions',
        loadComponent: () =>
          import('./features/bookings/goal-bookings-page').then((m) => m.GoalBookingsPage),
      },
      {
        path: 'transactions',
        loadComponent: () =>
          import('./features/bookings/bookings-page').then((m) => m.BookingsPage),
      },
      {
        path: 'transactions/:id',
        loadComponent: () => import('./features/bookings/booking-page').then((m) => m.BookingPage),
      },
      {
        path: 'accounts',
        loadComponent: () =>
          import('./features/accounts/accounts-page').then((m) => m.AccountsPage),
      },
      {
        path: 'accounts/:id',
        loadComponent: () => import('./features/accounts/account-page').then((m) => m.AccountPage),
      },
      {
        path: 'exemption',
        loadComponent: () =>
          import('./features/exemption/exemption-page').then((m) => m.ExemptionPage),
      },
      {
        path: 'exemption/orders/:id',
        loadComponent: () => import('./features/exemption/order-page').then((m) => m.OrderPage),
      },
      {
        path: 'exemption/usage',
        loadComponent: () => import('./features/exemption/usage-page').then((m) => m.UsagePage),
      },
      {
        path: 'more',
        loadComponent: () => import('./features/more/more-page').then((m) => m.MorePage),
      },
      {
        path: 'profile',
        canDeactivate: [mayLeaveGuard],
        loadComponent: () => import('./features/profile/profile-page').then((m) => m.ProfilePage),
      },
      {
        path: 'household',
        loadComponent: () =>
          import('./features/household/household-page').then((m) => m.HouseholdPage),
      },
      {
        path: 'admin',
        canDeactivate: [mayLeaveGuard],
        loadComponent: () => import('./features/admin/admin-page').then((m) => m.AdminPage),
      },
      {
        path: 'admin/log',
        loadComponent: () => import('./features/admin/log-page').then((m) => m.LogPage),
      },
      {
        path: 'admin/registration',
        loadComponent: () =>
          import('./features/admin/registration-page').then((m) => m.RegistrationPage),
      },
      {
        path: 'admin/status',
        loadComponent: () => import('./features/admin/status-page').then((m) => m.StatusPage),
      },
      {
        path: 'admin/users',
        loadComponent: () => import('./features/admin/users-page').then((m) => m.UsersPage),
      },
      {
        path: 'admin/users/:userId',
        loadComponent: () => import('./features/admin/user-page').then((m) => m.UserPage),
      },
      {
        path: 'notifications',
        loadComponent: () =>
          import('./features/notifications/notifications-page').then((m) => m.NotificationsPage),
      },
      {
        path: 'settings',
        loadComponent: () =>
          import('./features/settings/settings-page').then((m) => m.SettingsPage),
      },
      {
        path: 'settings/notifications',
        loadComponent: () =>
          import('./features/notifications/notification-settings-page').then(
            (m) => m.NotificationSettingsPage,
          ),
      },
      {
        path: 'settings/banks',
        loadComponent: () => import('./features/banks/banks-page').then((m) => m.BanksPage),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
