import { inject } from '@angular/core';
import { type CanActivateFn, Router, type UrlTree } from '@angular/router';
import { HOME_URL, type PendingStep, SessionService } from './session.service';
import { SignInFlow } from './sign-in-flow';

/**
 * Route guards of the start-up flow (A00–A05, signed-in area). Each waits for
 * `SessionService.start()` (`GET /api/config`, then `GET /api/auth/me`) and then decides:
 * while no user exists every route leads to the setup A00; an unreachable API leads to the
 * "unavailable" page; signed-out pages send a signed-in user home and vice versa.
 */
async function ready(): Promise<{ session: SessionService; redirect: (url: string) => UrlTree }> {
  const session = inject(SessionService);
  const router = inject(Router);
  await session.start();
  return { session, redirect: (url) => router.parseUrl(url) };
}

/** Before the configuration says otherwise: the unavailable page or the setup. */
function startRedirect(
  session: SessionService,
  redirect: (url: string) => UrlTree,
): UrlTree | null {
  if (session.unavailable()) return redirect('/unavailable');
  if (session.config()?.setupRequired) return redirect('/setup');
  return null;
}

/** A00: only while no user exists. */
export const setupGuard: CanActivateFn = async () => {
  const { session, redirect } = await ready();
  if (session.unavailable()) return redirect('/unavailable');
  if (session.config()?.setupRequired) return true;
  return redirect(session.user() ? HOME_URL : '/welcome');
};

/** A08: only right after the setup. A reload or a bookmark leads to the start page. */
export const setupDoneGuard: CanActivateFn = () =>
  inject(SignInFlow).administratorIsNew || inject(Router).parseUrl(HOME_URL);

/** A01–A04: only signed out. */
export const signedOutGuard: CanActivateFn = async () => {
  const { session, redirect } = await ready();
  return startRedirect(session, redirect) ?? (session.user() ? redirect(HOME_URL) : true);
};

/**
 * A06 and A07: only while a sign-in waits for this step. That is known in memory only, so a reload
 * or a bookmark leads to the password.
 */
export const pendingStepGuard =
  (step: PendingStep): CanActivateFn =>
  () =>
    inject(SessionService).pendingStep() === step || inject(Router).parseUrl('/login');

/** A02: only in registration mode `open` (ADR 0010); invitations sign up on A05. */
export const registrationOpenGuard: CanActivateFn = async () => {
  const { session, redirect } = await ready();
  return session.config()?.registrationMode === 'open' ? true : redirect('/welcome');
};

/** Reset link and invitation link: signed in or not, once the instance is set up. */
export const instanceReadyGuard: CanActivateFn = async () => {
  const { session, redirect } = await ready();
  return startRedirect(session, redirect) ?? true;
};

/** The signed-in area. */
export const signedInGuard: CanActivateFn = async () => {
  const { session, redirect } = await ready();
  return startRedirect(session, redirect) ?? (session.user() ? true : redirect('/welcome'));
};
