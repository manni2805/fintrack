import type { AdminOverview } from '@fintrack/shared';

/**
 * What S30 says about the sign-up: the mode, and how many invitations are open while only they let
 * somebody in.
 */
export function signUpText(
  { registrationMode, openInvitations }: AdminOverview,
  t: (key: string, params?: Record<string, unknown>) => string,
): string {
  const mode = t(`admin.registration.mode.${registrationMode}`);
  return registrationMode === 'invite' && openInvitations > 0
    ? t('admin.overview.withInvitations', { mode, n: openInvitations })
    : mode;
}
