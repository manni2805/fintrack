import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Api, clientAddress, SIGNED_OUT, type Named } from './api.ts';
import { test as base } from './base.ts';
import { ensureUser, type User } from './users.ts';

export { expect } from './base.ts';

interface WorkerFixtures {
  /** The user whose browser `page` is. */
  owner: User;
  /** Another user, in no household of `owner` unless a test invites them. */
  guest: User;
}

interface Fixtures {
  /** Off: `page` starts signed out. */
  signedIn: boolean;
  /** Prepares data as `owner`. */
  api: Api;
  /** A new, empty, shared household of `owner`, the active one: no test sees data of another. */
  household: Named;
  /** Opens a browser of its own for another user, on the same kind of device. */
  openAs: (user: User, options?: { keepPreferences?: boolean }) => Promise<Page>;
}

export const test = base.extend<Fixtures, WorkerFixtures>({
  owner: [
    async ({}, use, { parallelIndex }) => {
      await use(await ensureUser(`owner-${parallelIndex}`, 'Olivia Owner'));
    },
    { scope: 'worker' },
  ],
  guest: [
    async ({}, use, { parallelIndex }) => {
      await use(await ensureUser(`guest-${parallelIndex}`, 'Gustav Guest'));
    },
    { scope: 'worker' },
  ],
  signedIn: [true, { option: true }],
  storageState: async ({ signedIn, owner }, use) => {
    await use(signedIn ? owner.state : SIGNED_OUT);
  },
  api: async ({ owner }, use) => {
    const api = await Api.open(owner.state);
    await use(api);
    await api.close();
  },
  household: [
    async ({ api, language }, use) => {
      await api.send('PATCH', '/me/preferences', { language, theme: 'system' });
      await use(await api.household(`Haus ${randomUUID().slice(0, 8)}`));
    },
    { auto: true },
  ],
  openAs: async ({ browser, language, problems }, use) => {
    const opened: { close(): Promise<void> }[] = [];
    await use(async (user, { keepPreferences = false } = {}) => {
      if (!keepPreferences) {
        const api = await Api.open(user.state);
        opened.push(api);
        await api.send('PATCH', '/me/preferences', { language, theme: 'system' });
      }
      const context = await browser.newContext({
        storageState: user.state,
        extraHTTPHeaders: { 'X-Forwarded-For': clientAddress() },
      });
      opened.push(context);
      await problems.watch(context);
      return context.newPage();
    });
    for (const one of opened) await one.close();
  },
});
