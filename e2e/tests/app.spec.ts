// FinTrack as an installed app: the manifest, the offer to install it, and a new version.
import { type BrowserContext, chromium, type Page } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { clientAddress } from '../support/api.ts';
import { environment } from '../support/environment.ts';
import { expect, test } from '../support/fixtures.ts';

test('the manifest and the icons are there, with their media types', async ({ page }) => {
  await page.goto('/');
  const cdp = await page.context().newCDPSession(page);
  // Chromium reads the manifest under the CSP of the page and names what it cannot use.
  const manifest = await cdp.send('Page.getAppManifest');
  expect(manifest.url).toMatch(/\/manifest\.webmanifest$/);
  expect(manifest.errors).toEqual([]);

  const { icons } = JSON.parse(manifest.data ?? '{}') as { icons: { src: string }[] };
  const files = {
    '/manifest.webmanifest': 'application/manifest+json',
    '/icons/apple-touch-icon.png': 'image/png',
    '/icons/icon.svg': 'image/svg+xml',
    '/favicon.ico': 'image/x-icon',
    ...Object.fromEntries(icons.map(({ src }) => [src, 'image/png'])),
  };
  expect(Object.keys(files)).toHaveLength(7);
  for (const [file, type] of Object.entries(files)) {
    const response = await page.request.get(file);
    expect.soft(response.status(), file).toBe(200);
    expect.soft(response.headers()['content-type'], file).toBe(type);
    // Otherwise a new icon would not arrive with an update.
    expect.soft(response.headers()['cache-control'], file).toBe('no-cache');
  }
});

test.describe('in Chrome', () => {
  test.use({ signedIn: false });

  test('the browser counts FinTrack as installable', async ({ baseURL, problems }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-en', 'the same in every language and size');
    const folder = await mkdtemp(path.join(tmpdir(), 'fintrack-chrome-'));
    let context: BrowserContext | undefined;
    try {
      // The headless shell of the other tests finds no fault with any page, and a private window can
      // install nothing: this needs the Chrome of the computer with a profile.
      context = await chromium
        .launchPersistentContext(folder, {
          channel: 'chrome',
          args: [`--ignore-certificate-errors-spki-list=${environment().spki}`],
          extraHTTPHeaders: { 'X-Forwarded-For': clientAddress() },
        })
        .catch((error: Error) => {
          if (process.env['CI'] || !/is not found/.test(error.message)) throw error;
          return undefined;
        });
      test.skip(!context, 'Chrome is not installed on this computer');
      if (!context) return;
      await problems.watch(context);
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      const faults = async (url: string) => {
        await page.goto(`${baseURL}${url}`);
        const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
        return installabilityErrors.map(({ errorId }) => errorId);
      };
      // Proof that this browser does look: a text file has no manifest.
      expect(await faults('/licenses/lucide.txt')).toEqual(['no-manifest']);
      expect(await faults('/login')).toEqual([]);
    } finally {
      await context?.close();
      await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });
});

/** The headless browser never offers an installation itself; this is what Chrome sends. */
const offerInstallation = (page: Page) =>
  page.evaluate(() => {
    const prompt = () => {
      document.documentElement.dataset['prompted'] = 'yes';
      return Promise.resolve({ outcome: 'accepted' });
    };
    const event = new Event('beforeinstallprompt', { cancelable: true });
    window.dispatchEvent(Object.assign(event, { prompt }));
  });

test('the overview offers the installation once, the settings always', async ({
  page,
  texts: { t },
}) => {
  const sheet = page.getByRole('dialog', { name: t('install.title') });
  const install = page.getByRole('button', { name: t('install.action') });
  await page.goto('/');
  await expect(page.getByRole('navigation').first()).toBeVisible();
  await offerInstallation(page);
  await sheet.getByRole('button', { name: t('common.later') }).click();
  await expect(sheet).toBeHidden();

  await page.goto('/settings');
  await expect(page.getByText(t('settings.about.version'), { exact: true })).toBeVisible();
  await expect(install).toBeHidden();
  await offerInstallation(page);
  await install.click();
  await sheet.getByRole('button', { name: t('install.action') }).click();
  await expect(sheet).toBeHidden();
  await expect(page.locator('html[data-prompted]')).toBeAttached();
  await expect(install).toBeHidden();
});

test('a new version says so, and “Reload” starts it', async ({ page, context, texts: { t } }) => {
  const newVersion = page.locator('meta[name="e2e-version"]');
  const message = page.getByText(t('update.ready.title'));
  await page.goto('/settings');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(page.getByText(t('settings.about.version'), { exact: true })).toBeVisible();

  // The server was updated (tools/e2e-proxy.mjs). The next start still has the old version, and the
  // service worker loads the new one behind it.
  await context.setExtraHTTPHeaders({
    'X-Forwarded-For': clientAddress(),
    'X-E2E-New-Version': '1',
  });
  await page.reload();
  await expect(message).toBeVisible({ timeout: 30_000 });
  await expect(newVersion).not.toBeAttached();

  await page.getByRole('button', { name: t('update.reload') }).click();
  await expect(newVersion).toBeAttached();
  await expect(page.getByText(t('settings.about.version'), { exact: true })).toBeVisible();
  await expect(message).toBeHidden();
});
