import { violations } from '../support/axe.ts';
import { password } from '../support/environment.ts';
import { expect, test } from '../support/base.ts';
import { Texts } from '../support/texts.ts';
import { ADMIN, saveUser } from '../support/users.ts';

// The only test on an empty instance; every other project waits for it (playwright.config.ts).
test('the first visitor sets the instance up and becomes its administrator', async ({
  page,
  problems,
  texts: { t },
}) => {
  problems.allow(/status of 400 .*\/api\/setup/);
  const english = new Texts('en');
  const admin = { name: 'Ada Admin', email: 'admin@example.test' };

  await page.goto('/goals');
  await expect(page).toHaveURL('/setup');
  await expect(page.getByRole('heading', { name: t('auth.setup.title') })).toBeVisible();
  await page.getByRole('button', { name: t('settings.language.switchTo') }).click();
  await expect(page.getByRole('heading', { name: english.t('auth.setup.title') })).toBeVisible();
  await page.getByRole('button', { name: english.t('settings.language.switchTo') }).click();

  await page.getByLabel(t('auth.field.name'), { exact: true }).fill(admin.name);
  await page.getByLabel(t('auth.field.email')).fill(admin.email);
  await page.getByLabel(t('auth.field.password'), { exact: true }).fill('kurz');
  await page.getByRole('button', { name: t('auth.setup.submit') }).click();
  await expect(page.getByText(t('errors.field.PASSWORD_TOO_SHORT', { min: 12 }))).toBeVisible();

  await page.getByLabel(t('auth.field.password'), { exact: true }).fill(password());
  await page.getByRole('button', { name: t('auth.setup.submit') }).click();
  await expect(page.getByRole('heading', { name: t('auth.setupDone.title') })).toBeVisible();
  await expect(page).toHaveURL('/setup/done');
  // The page comes only once, so no other test can look at it.
  expect.soft(await violations(page), '/setup/done').toEqual([]);
  await page.getByRole('button', { name: t('auth.setupDone.continue') }).click();
  await expect(page.getByRole('heading', { name: t('nav.overview') })).toBeVisible();
  await expect(page.getByText(t('empty.overview.title'))).toBeVisible();

  await page.goto('/setup');
  await expect(page, 'the setup is closed for good').toHaveURL('/');

  saveUser(ADMIN, { ...admin, state: await page.context().storageState() });
});
