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

  // The log has it, with the person and who did it.
  const personId = new URL(admin.url()).pathname.split('/').at(-1)!;
  await admin.goto('/admin/log');
  const rows = admin.locator('.ft-log-row');
  await admin.getByLabel(tAdmin('admin.log.filter.person'), { exact: true }).selectOption(personId);
  await admin
    .getByLabel(tAdmin('admin.log.filter.event'), { exact: true })
    .selectOption('administration');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText(tAdmin('admin.log.event.accountActivated'));
  await rows.last().click();
  const entry = admin.getByRole('dialog');
  await expect(entry).toContainText(tAdmin('admin.log.event.accountDeactivated'));
  await expect(entry).toContainText('Ada Admin');
  await expect(entry).toContainText('admin.user.deactivated');
});

test('somebody signs up with an invitation of the administrator, which is gone then', async ({
  page,
  openAs,
  texts: { t },
}) => {
  const id = randomUUID().slice(0, 8);
  const note = `Ina ${id}`;
  const email = `invited-${id}@example.test`;
  const admin = await openAs(await ensureUser(ADMIN, ''), { keepPreferences: true });
  await admin.goto('/admin');
  const { t: tAdmin } = await textsOf(admin);
  const invitation = admin.getByRole('button', { name: note });

  const link = await test.step('create the invitation', async () => {
    await admin.getByRole('button', { name: tAdmin('admin.registration.title') }).click();
    await admin.getByRole('button', { name: tAdmin('admin.invite.title') }).click();
    const sheet = admin.getByRole('dialog');
    await sheet.getByLabel(tAdmin('admin.invite.note')).fill(note);
    await sheet.getByLabel(tAdmin('admin.invite.email')).fill(email);
    await sheet.getByRole('button', { name: tAdmin('admin.invite.submit') }).click();
    const shown = await sheet.getByText(/#token=/).innerText();
    await sheet.getByRole('button', { name: tAdmin('common.done') }).click();
    await expect(invitation).toBeVisible();
    await expect(admin.getByText(shown)).toHaveCount(0);
    return shown;
  });

  await test.step('sign up with it', async () => {
    await page.goto(link);
    await page.getByLabel(t('auth.field.name')).fill('Ina Invited');
    await page.getByLabel(t('auth.field.email')).fill(email);
    await page.getByLabel(t('auth.field.password'), { exact: true }).fill(password());
    await page.getByRole('button', { name: t('auth.createAccount') }).click();
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('navigation').first()).toBeVisible();
  });

  await admin.reload();
  await expect(admin.getByText(tAdmin('admin.registration.who')).first()).toBeVisible();
  await expect(invitation).toHaveCount(0);
});
