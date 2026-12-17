import { HttpContextToken } from '@angular/common/http';

/**
 * Marks a request whose `401` must not open the re-login dialog (E5): the session check at start,
 * setup, sign-up, sign-in, password reset and sign-out themselves.
 */
export const SKIP_RELOGIN = new HttpContextToken<boolean>(() => false);

/**
 * Marks a request that cannot be undone: its `401` opens the dialog, but the request is not sent
 * again afterwards. It fails with that `401` while the same user is signed in again, so the caller
 * can say so and leave the decision to the user (ADR 0005).
 */
export const NO_REPLAY = new HttpContextToken<boolean>(() => false);
