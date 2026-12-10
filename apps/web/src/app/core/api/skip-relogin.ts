import { HttpContextToken } from '@angular/common/http';

/**
 * Marks a request whose `401` must not open the re-login dialog (E5): the session check at start,
 * setup, sign-up, sign-in, password reset and sign-out themselves.
 */
export const SKIP_RELOGIN = new HttpContextToken<boolean>(() => false);
