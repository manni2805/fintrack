import { expect, test } from '../support/fixtures.ts';
import { Texts } from '../support/texts.ts';

test('language and appearance survive a reload and apply on another device', async ({
  page,
  language,
  owner,
  openAs,
  texts: { t },
}) => {
  const other = language === 'de' ? 'en' : 'de';
  const translated = new Texts(other).t;

  await page.goto('/settings');
  await page.getByRole('radio', { name: t('settings.appearance.dark') }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/me/preferences') &&
      (response.request().postData() ?? '').includes('language'),
  );
  await page.getByRole('radio', { name: t(`settings.language.${other}`) }).click();
  await expect(page.getByRole('heading', { name: translated('nav.settings') })).toBeVisible();
  expect((await saved).ok()).toBe(true);

  await page.reload();
  await expect(page.getByRole('heading', { name: translated('nav.settings') })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', other);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(
    page.getByRole('radio', { name: translated('settings.appearance.dark') }),
  ).toBeChecked();

  const device = await openAs(owner, { keepPreferences: true });
  await device.goto('/settings');
  await expect(device.getByRole('heading', { name: translated('nav.settings') })).toBeVisible();
  await expect(device.locator('html')).toHaveAttribute('data-theme', 'dark');
});
