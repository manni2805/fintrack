import { Location } from '@angular/common';
import { inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

/**
 * Reads the one-time token of a reset or invitation link from the URL fragment (`#token=…`,
 * ADR 0012) and removes the fragment from the address bar with `history.replaceState`, so it does
 * not stay in the history or get copied with the address. The token is only kept in the page's
 * memory and sent to the API in a request body; it is never logged. Call it in an injection
 * context (a field of the page).
 */
export function takeFragmentToken(): string | null {
  const route = inject(ActivatedRoute);
  const location = inject(Location);
  const fragment = route.snapshot.fragment;
  if (fragment !== null) location.replaceState(location.path(false));
  const token = new URLSearchParams(fragment ?? '').get('token');
  return token && /^[A-Za-z0-9_-]{16,256}$/.test(token) ? token : null;
}
