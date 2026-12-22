// End-to-end tests against the production images. Start them with `pnpm test:e2e` (tools/e2e.mjs):
// it starts the stack and sets the variables read here.
import { defineConfig } from '@playwright/test';
import type { Options } from './support/base.ts';
import { environment } from './support/environment.ts';

const { baseUrl, spki } = environment();

const desktop = { viewport: { width: 1280, height: 800 } };
const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const german = { language: 'de', locale: 'de-DE' } as const;
const english = { language: 'en', locale: 'en-GB' } as const;

export default defineConfig<Options>({
  testDir: 'tests',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: !!process.env['CI'],
  // A test that passes only the second time is a finding.
  retries: 0,
  workers: process.env['CI'] ? 4 : 2,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  // Only text, which tools/e2e.mjs can clean of secrets. The HTML report packs its data in an
  // archive and shows every typed value.
  reporter: 'list',
  use: {
    baseURL: baseUrl,
    timezoneId: 'Europe/Berlin',
    // A trace records every typed password and every cookie and cannot be cleaned: never.
    trace: 'off',
    video: 'off',
    screenshot: 'only-on-failure',
    // Accepts the certificate of this run and no other. `ignoreHTTPSErrors` would accept every one,
    // and Chromium registers no service worker behind it.
    launchOptions: { args: [`--ignore-certificate-errors-spki-list=${spki}`] },
  },
  projects: [
    { name: 'setup', testMatch: 'setup.ts', use: { ...desktop, ...german } },
    { name: 'desktop-de', dependencies: ['setup'], use: { ...desktop, ...german } },
    { name: 'desktop-en', dependencies: ['setup'], use: { ...desktop, ...english } },
    { name: 'phone-de', dependencies: ['setup'], use: { ...phone, ...german } },
    { name: 'phone-en', dependencies: ['setup'], use: { ...phone, ...english } },
  ],
});
