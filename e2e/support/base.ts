import { test as playwright, expect } from '@playwright/test';
import { clientAddress } from './api.ts';
import { Problems } from './problems.ts';
import { type Language, Texts } from './texts.ts';

export interface Options {
  /** Language of the project, for the browser and the account. */
  language: Language;
}

interface Base {
  problems: Problems;
  texts: Texts;
}

/** For every page of the suite: the texts of the language, and no error goes unnoticed. */
export const test = playwright.extend<Options & Base>({
  language: ['de', { option: true }],
  // Every test is a device of its own for the rate limits (tools/e2e-proxy.mjs).
  extraHTTPHeaders: async ({}, use) => {
    await use({ 'X-Forwarded-For': clientAddress() });
  },
  texts: async ({ language }, use) => {
    await use(new Texts(language));
  },
  problems: [
    async ({ context }, use) => {
      const problems = new Problems();
      await problems.watch(context);
      await use(problems);
      expect(problems.open(), 'console errors, exceptions and CSP violations').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
