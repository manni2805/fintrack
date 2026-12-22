import { password } from '../support/environment.ts';
import { expect, test } from '../support/fixtures.ts';

test.use({ signedIn: false });

test('a wrong password is refused, the right one signs in', async ({
  page,
  owner,
  household,
  problems,
  texts: { t },
}) => {
  problems.allow(/status of 401 .*\/api\/auth\/login\)$/);
  await page.goto('/');
  await expect(page).toHaveURL('/welcome');
  await page.getByRole('button', { name: t('auth.signIn') }).click();

  await page.getByLabel(t('auth.field.email')).fill(owner.email);
  await page.getByLabel(t('auth.field.password'), { exact: true }).fill('not the right password');
  await page.getByRole('button', { name: t('auth.signIn') }).click();
  await expect(page.getByText(t('errors.code.INVALID_CREDENTIALS'))).toBeVisible();
  await expect(page).toHaveURL('/login');

  await page.getByLabel(t('auth.field.password'), { exact: true }).fill(password());
  await page.getByRole('button', { name: t('auth.signIn') }).click();
  await expect(page.getByRole('heading', { name: t('nav.overview') })).toBeVisible();
  await expect(page.getByRole('button', { name: household.name }).first()).toBeVisible();
});

test('after signing out, Back and the old addresses show nothing private', async ({
  page,
  owner,
  api,
  household,
  texts: { t, money },
}) => {
  const account = await api.account(household.id, 'Geheimes Konto', 123_456);
  await page.goto('/login');
  await page.getByLabel(t('auth.field.email')).fill(owner.email);
  await page.getByLabel(t('auth.field.password'), { exact: true }).fill(password());
  await page.getByRole('button', { name: t('auth.signIn') }).click();
  await expect(page.getByText(money(123_456)).first()).toBeVisible();
  await page.goto(`/accounts/${account.id}`);
  await expect(page.getByRole('heading', { name: account.name })).toBeVisible();

  await page.goto('/profile');
  await page
    .getByRole('button', { name: t('auth.signOut'), exact: true })
    .last()
    .click();
  const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
  await dialog.getByRole('button', { name: t('auth.signOut') }).click();
  await expect(page.getByText(t('auth.signedOut')).first()).toBeVisible();

  const nothingPrivate = async () => {
    await expect(page).toHaveURL(/\/(welcome|login)$/);
    await expect(page.getByRole('button', { name: t('auth.signIn') })).toBeVisible();
    for (const text of [account.name, owner.name, household.name, money(123_456)]) {
      await expect(page.getByText(text)).toHaveCount(0);
    }
  };
  await nothingPrivate();
  await page.goBack();
  await nothingPrivate();
  await page.goto(`/accounts/${account.id}`);
  await nothingPrivate();
});
