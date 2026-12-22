import type { Page } from '@playwright/test';
import type { Api, Named } from '../support/api.ts';
import { expect, test } from '../support/fixtures.ts';

async function savings(api: Api, household: Named) {
  const account = await api.account(household.id, 'Tagesgeld', 150_000);
  const goal = await api.goal(household.id, 'Portugal', account.id, 80_000);
  await api.booking(household.id, goal.id, 'in', 25_000);
  return { account, goal };
}

/** The service worker answers only pages that load after it is ready. */
async function installed(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
}

test.beforeEach(({ problems }) => {
  // What the browser and Angular's service worker say about a request without a connection.
  problems.allow(/ERR_INTERNET_DISCONNECTED/, /status of 504/);
});

test('without a connection the open page stays readable and saving is refused', async ({
  page,
  context,
  api,
  household,
  texts: { t, money, typed },
}) => {
  const { goal } = await savings(api, household);
  await page.goto(`/goals/${goal.id}`);
  await installed(page);
  const deposit = page.getByRole('button', { name: t('transaction.doDeposit'), exact: true });
  await deposit.click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel(t('transaction.amount')).fill(typed(1_000));
  const save = sheet.getByRole('button', { name: t('transaction.saveDeposit') });
  await expect(save).toBeEnabled();

  await context.setOffline(true);
  await expect(save).toBeDisabled();
  await expect(save).toHaveAccessibleDescription(t('offline.sheetHint'));
  await expect(sheet.getByLabel(t('transaction.amount'))).toHaveValue(typed(1_000));

  await sheet.getByRole('button', { name: t('common.close') }).click();
  await expect(page.getByText(t('offline.title'), { exact: true })).toBeVisible();
  await expect(page.getByText(money(25_000)).first()).toBeVisible();
  await expect(deposit).toBeDisabled();

  await test.step('a reload starts the app from the device', async () => {
    await page.reload();
    await expect(page.getByText(t('auth.unavailable.title'))).toBeVisible();
  });

  await context.setOffline(false);
  await page.getByRole('button', { name: t('auth.unavailable.retry') }).click();
  await page.goto(`/goals/${goal.id}`);
  await expect(page.getByText(money(25_000)).first()).toBeVisible();
  await expect(deposit).toBeEnabled();
});

// The app keeps no data on the device yet: OfflineCache in apps/web is still empty (ADR 0014).
// Remove `fixme` with the pull request that builds the cache, and the step on the reload above.
test.fixme('without a connection, pages seen before open again', async ({
  page,
  context,
  api,
  household,
  texts: { t, money },
}) => {
  const { account, goal } = await savings(api, household);
  await page.goto('/');
  await installed(page);
  await expect(page.getByText(money(150_000))).toBeVisible();
  await page.goto(`/goals/${goal.id}`);
  await expect(page.getByText(money(25_000)).first()).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(t('offline.title'), { exact: true })).toBeVisible();
  await expect(page.getByText(money(25_000)).first()).toBeVisible();
  await page.goto('/');
  await expect(page.getByText(money(150_000))).toBeVisible();

  await page.goto(`/accounts/${account.id}`);
  await expect(page.getByText(t('offline.notAvailable.title'))).toBeVisible();
});
