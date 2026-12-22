import { readFile } from 'node:fs/promises';
import { today } from '../support/api.ts';
import { expect, test } from '../support/fixtures.ts';

test('the filter of all transactions narrows the list and its CSV export', async ({
  page,
  api,
  household,
  language,
  texts: { t, money },
}) => {
  const account = await api.account(household.id, 'Tagesgeld', 0);
  const bike = await api.goal(household.id, 'Fahrrad', account.id, 90_000);
  const sofa = await api.goal(household.id, 'Sofa', account.id, 120_000);
  await api.booking(household.id, bike.id, 'in', 123_450);
  await api.booking(household.id, bike.id, 'out', 5_005);
  await api.booking(household.id, sofa.id, 'in', 7_700);
  // The system's share dialog, which phones with Chromium offer instead, cannot be tested.
  await page.addInitScript(() => Reflect.deleteProperty(Navigator.prototype, 'canShare'));

  // Visible above the list, and once more for screen readers with the role `status`.
  const count = (n: number) =>
    page.getByRole('paragraph').filter({ hasText: t('transaction.count', { n }) });

  await page.goto('/transactions');
  await expect(count(3)).toBeVisible();

  // On a phone the filters are folded in.
  const filters = page.getByRole('button', { name: t('filter.toggleLabel', { count: 0 }) });
  const goals = page.getByRole('button', { name: new RegExp(`^${t('filter.goal')} `) });
  await expect(filters.or(goals).first()).toBeVisible();
  if (await filters.isVisible()) await filters.click();
  await goals.click();
  await page.getByRole('checkbox', { name: 'Fahrrad' }).check();
  await page.keyboard.press('Escape');
  await expect(count(2)).toBeVisible();
  await page.getByRole('radio', { name: t('transaction.show.out') }).click();
  await expect(count(1)).toBeVisible();
  await expect(page.getByRole('button', { name: money(5_005) })).toBeVisible();
  await expect(page.getByRole('button', { name: money(7_700) })).toHaveCount(0);

  await page.reload();
  await expect(count(1)).toBeVisible();

  await page.getByRole('button', { name: t('common.export') }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText(t('export.count', { n: 1 }))).toBeVisible();
  await sheet.getByRole('radio', { name: t('export.csv') }).click();
  const download = page.waitForEvent('download');
  await sheet.getByRole('button', { name: t('export.download') }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.csv$/);

  const [header, ...rows] = (await readFile(await file.path(), 'utf8')).trimEnd().split('\r\n');
  const expected = {
    de: [`${today()};Fahrrad;Tagesgeld;Auszahlung;-50,05;;Von Hand;Olivia Owner`],
    en: [`${today()},Fahrrad,Tagesgeld,Withdrawal,-50.05,,Manual,Olivia Owner`],
  };
  expect(header).toContain(t('filter.goal'));
  expect(rows).toEqual(expected[language]);
});
