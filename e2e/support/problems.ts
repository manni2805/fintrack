import type { BrowserContext } from '@playwright/test';

/**
 * Collects what no page of the app may do: console errors, uncaught exceptions and violations of the
 * CSP (ADR 0013). The fixtures of `base.ts` watch every browser context and fail the test on them.
 */
export class Problems {
  private readonly found: string[] = [];
  /** Without a session the start of the app asks who is signed in and is told: nobody. */
  private readonly allowed: RegExp[] = [/status of 401 .*\/api\/auth\/me\)$/];

  async watch(context: BrowserContext): Promise<void> {
    context.on('console', (message) => {
      if (message.type() !== 'error') return;
      this.found.push(`console: ${message.text()} (${withoutFragment(message.location().url)})`);
    });
    context.on('weberror', (error) => this.found.push(`exception: ${error.error().message}`));
    // Chromium reports most violations in the console itself; the event covers every directive.
    await context.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (event) => {
        console.error(`CSP violation of ${event.violatedDirective}: ${event.blockedURI}`);
      });
    });
  }

  /** For a test that provokes an error on purpose, e.g. the 401 of a wrong password. */
  allow(...patterns: RegExp[]): void {
    this.allowed.push(...patterns);
  }

  /** What was found and not allowed. */
  open(): string[] {
    return this.found.filter((problem) => !this.allowed.some((pattern) => pattern.test(problem)));
  }
}

const withoutFragment = (url: string) => url.replace(/#.*/, '');
