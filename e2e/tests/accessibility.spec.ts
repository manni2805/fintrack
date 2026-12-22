import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from '../support/fixtures.ts';
import { ADMIN, ensureUser } from '../support/users.ts';

/** Rules of WCAG 2.2 AA and the best practices of axe that the page breaks, with the elements. */
async function violations(page: Page) {
  // A page or sheet on its way in is half transparent, which axe takes for a low contrast. It starts
  // to move only a frame or two after it is there.
  await page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    for (let n = 0; n < 3; n++) await frame();
    await Promise.all(
      document.getAnimations().map((animation) => animation.finished.catch(() => null)),
    );
  });
  const { violations: found } = await new AxeBuilder({ page }).analyze();
  return found.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target).join(', ')}`);
}

test('the main pages have no accessibility problem axe can find', async ({
  page,
  owner,
  api,
  household,
  texts: { t },
}) => {
  const account = await api.account(household.id, 'Tagesgeld', 150_000);
  const goal = await api.goal(household.id, 'Portugal', account.id, 80_000);
  const booking = await api.booking(household.id, goal.id, 'in', 25_000);

  for (const { path, shows } of [
    { path: '/', shows: goal.name },
    { path: '/goals', shows: goal.name },
    { path: `/goals/${goal.id}`, shows: t('goal.rates') },
    { path: '/accounts', shows: account.name },
    { path: `/accounts/${account.id}`, shows: goal.name },
    { path: '/transactions', shows: t('transaction.count', { n: 1 }) },
    { path: `/transactions/${booking}`, shows: goal.name },
    { path: '/household', shows: t('household.you', { name: owner.name }) },
    { path: '/profile', shows: t('profile.thisDevice') },
    { path: '/settings', shows: t('settings.about.version') },
    { path: '/settings/banks', shows: t('banks.footer') },
  ]) {
    await page.goto(path);
    await expect(page.getByText(shows).first()).toBeVisible();
    expect.soft(await violations(page), path).toEqual([]);
  }

  await page.goto(`/goals/${goal.id}`);
  await page.getByRole('button', { name: t('transaction.doDeposit'), exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect.soft(await violations(page), 'deposit sheet').toEqual([]);
});

test('the administration has no accessibility problem axe can find', async ({ openAs, guest }) => {
  const page = await openAs(await ensureUser(ADMIN, ''), { keepPreferences: true });
  await page.goto('/admin');
  await expect(page.locator('pn-list')).toHaveCount(3);
  expect.soft(await violations(page), '/admin').toEqual([]);
  await page.goto('/admin/users');
  await expect(page.getByText(guest.email)).toBeVisible();
  expect.soft(await violations(page), '/admin/users').toEqual([]);
  await page.getByRole('button', { name: guest.email }).click();
  await expect(page.getByRole('heading', { name: guest.name })).toBeVisible();
  expect.soft(await violations(page), 'one user').toEqual([]);
  await page.goto('/admin/registration');
  await expect(page.getByRole('radiogroup')).toBeVisible();
  expect.soft(await violations(page), '/admin/registration').toEqual([]);
  // The setup and the sign-ups of this run are in it.
  await page.goto('/admin/log');
  const entry = page.locator('.ft-log-row').first();
  await expect(entry).toBeVisible();
  expect.soft(await violations(page), '/admin/log').toEqual([]);
  await entry.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect.soft(await violations(page), 'one entry of the log').toEqual([]);
});

test.describe('signed out', () => {
  test.use({ signedIn: false });

  test('the sign-in has no accessibility problem axe can find', async ({ page, texts: { t } }) => {
    await page.goto('/login');
    await expect(page.getByRole('button', { name: t('auth.signIn') })).toBeVisible();
    expect(await violations(page)).toEqual([]);
  });
});
