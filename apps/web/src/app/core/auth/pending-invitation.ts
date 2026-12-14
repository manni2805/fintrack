import { Injectable, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';

/** The pages between "Sign in" on A05 and the way back to it. */
const SIGN_IN_PAGES = /^\/(invitation|login|register|forgot-password)\b/;

/**
 * The token of an invitation while its reader signs in (A05 → A03 → A06 or A07 → A05). In memory
 * only, never in storage or the address, so a reload forgets it and the link has to be opened again.
 * A05 takes it out again; leaving the sign-in pages drops it, so that it never waits for somebody
 * else who signs in here later.
 */
@Injectable({ providedIn: 'root' })
export class PendingInvitation {
  private readonly router = inject(Router);
  private token: string | null = null;

  constructor() {
    this.router.events.subscribe((event) => {
      if (event instanceof NavigationEnd && !SIGN_IN_PAGES.test(event.urlAfterRedirects)) {
        this.token = null;
      }
    });
  }

  hold(token: string): void {
    this.token = token;
  }

  waits(): boolean {
    return this.token !== null;
  }

  take(): string | null {
    const token = this.token;
    this.token = null;
    return token;
  }
}
