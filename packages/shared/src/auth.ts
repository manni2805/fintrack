/** Response of `GET /api/auth/csrf`: the synchronizer token for `X-CSRF-Token` (ADR 0012). */
export interface CsrfResponse {
  csrfToken: string;
}
