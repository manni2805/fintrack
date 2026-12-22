import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { password } from '../support/environment.ts';
import { expect, test } from '../support/fixtures.ts';
import { type Language, Texts } from '../support/texts.ts';
import { ADMIN, ensureUser } from '../support/users.ts';

test.use({ signedIn: false });

/** All projects share the one administrator, so nobody changes their language: the page says it. */
async function textsOf(page: Page): Promise<Texts> {
  await expect(page.getByRole('navigation').first()).toBeVisible();
  return new Texts((await page.locator('html').getAttribute('lang')) as Language);
}

test('a deactivated person cannot sign in and learns why, until the account is active again', async ({
  page,
  openAs,
  problems,
  texts: { t },
}) => {
  problems.allow(/status of 403 .*\/api\/auth\/login\)$/);
  // A person of their own: the account is out of use for a while.
  const person = await ensureUser(`deactivated-${randomUUID().slice(0, 8)}`, 'Dora Deactivated');
  const signIn = async () => {
    await page.getByLabel(t('auth.field.password'), { exact: true }).fill(password());
    await page.getByRole('button', { name: t('auth.signIn') }).click();
  };

  const admin = await openAs(await ensureUser(ADMIN, ''), { keepPreferences: true });
  await admin.goto('/admin');
  const { t: tAdmin } = await textsOf(admin);
  // The name of the row ends with the number of users.
  await admin.getByRole('button', { name: new RegExp(`^${tAdmin('admin.users.title')}`) }).click();
  await admin.getByRole('searchbox').fill(person.email.toUpperCase());
  await admin.getByRole('button', { name: person.email }).click();
  await admin.getByRole('button', { name: tAdmin('admin.user.deactivate.action') }).click();
  await admin
    .getByRole('alertdialog')
    .or(admin.getByRole('dialog'))
    .getByRole('button', { name: tAdmin('admin.user.deactivate.confirm'), exact: true })
    .click();
  const activate = admin.getByRole('button', { name: tAdmin('admin.user.activate.action') });
  await expect(activate).toBeVisible();

  await page.goto('/login');
  await page.getByLabel(t('auth.field.email')).fill(person.email);
  await signIn();
  await expect(page.getByText(t('errors.code.ACCOUNT_DEACTIVATED')).first()).toBeVisible();
  await expect(page).toHaveURL('/login');
  await expect(page.getByLabel(t('auth.field.email'))).toHaveValue(person.email);

  await activate.click();
  await expect(
    admin.getByRole('button', { name: tAdmin('admin.user.deactivate.action') }),
  ).toBeVisible();
  await signIn();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('navigation').first()).toBeVisible();
});
