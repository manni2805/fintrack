import type { Page } from '@playwright/test';
import { expect, test } from '../support/fixtures.ts';

/** A key figure (Pane `Stat`): label and amount are plain text without a role. */
const figure = (page: Page, label: string) =>
  page.locator('pn-stat').filter({ has: page.getByText(label, { exact: true }) });

test('an account, a goal, a deposit and a withdrawal add up on every page', async ({
  page,
  texts: { t, money, typed },
}) => {
  const sheet = page.getByRole('dialog');

  await test.step('add an account with €1,500.00', async () => {
    await page.goto('/');
    await page.getByRole('button', { name: t('account.add') }).click();
    await sheet.getByLabel(t('account.field.name'), { exact: true }).fill('Tagesgeld');
    await sheet.getByLabel(t('account.field.type')).selectOption(t('account.type.savings'));
    await sheet.getByLabel(t('account.field.balance')).fill(typed(150_000));
    await sheet.getByRole('button', { name: t('account.add') }).click();
    await expect(sheet).toHaveCount(0);
  });

  await test.step('create a savings goal of €800.00 on it', async () => {
    await page.goto('/goals');
    await page
      .getByRole('button', { name: t('goal.create') })
      .last()
      .click();
    await sheet.getByLabel(t('goal.field.name'), { exact: true }).fill('Portugal');
    await sheet.getByLabel(t('goal.field.target')).fill(typed(80_000));
    await sheet.getByLabel(t('goal.field.account')).selectOption('Tagesgeld');
    await sheet.getByRole('button', { name: t('goal.create') }).click();
    await expect(sheet).toHaveCount(0);
  });

  await test.step('pay in €250.50, take out €100.25', async () => {
    await page.goto('/goals');
    await page.getByRole('button', { name: 'Portugal' }).click();
    await page.getByRole('button', { name: t('transaction.doDeposit'), exact: true }).click();
    await sheet.getByLabel(t('transaction.amount')).fill(typed(25_050));
    await sheet.getByRole('button', { name: t('transaction.saveDeposit') }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByText(money(25_050)).first()).toBeVisible();

    await page.getByRole('button', { name: t('transaction.doWithdraw'), exact: true }).click();
    await sheet.getByLabel(t('transaction.amount')).fill(typed(25_051));
    await sheet.getByRole('button', { name: t('transaction.saveWithdrawal') }).click();
    const tooMuch = t('errors.field.WITHDRAWAL_EXCEEDS_SAVED', { maxCents: money(25_050) });
    await expect(sheet.getByText(tooMuch).first()).toBeVisible();
    await sheet.getByLabel(t('transaction.amount')).fill(typed(10_025));
    await sheet.getByRole('button', { name: t('transaction.saveWithdrawal') }).click();
    await expect(sheet).toHaveCount(0);
  });

  const saved = 15_025;
  await test.step('S03: the goal', async () => {
    await expect(page.getByText(money(saved)).first()).toBeVisible();
    await expect(page.getByText(money(80_000 - saved)).first()).toBeVisible();
    await expect(page.getByRole('button', { name: money(25_050) })).toContainText('+');
    await expect(page.getByRole('button', { name: money(10_025) })).toContainText('−');
  });

  await test.step('S07: the account, whose balance is kept by hand', async () => {
    await page.getByRole('button', { name: 'Tagesgeld' }).click();
    await expect(page.getByRole('heading', { name: 'Tagesgeld' })).toBeVisible();
    await expect(figure(page, t('account.balance'))).toContainText(money(150_000));
    const line = t('goal.amountOfTarget', { saved: money(saved), target: money(80_000) });
    await expect(page.getByRole('button', { name: 'Portugal' }).first()).toContainText(line);
  });

  await test.step('S01: the overview', async () => {
    await page.goto('/');
    await expect(page.getByText(money(150_000))).toBeVisible();
    await expect(figure(page, t('goal.saved'))).toContainText(money(saved));
    await expect(figure(page, t('overview.paidIn'))).toContainText(money(25_050));
  });
});
