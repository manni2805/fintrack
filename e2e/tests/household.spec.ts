import type { Page } from '@playwright/test';
import type { Api, Named } from '../support/api.ts';
import { Api as Client } from '../support/api.ts';
import { expect, test } from '../support/fixtures.ts';
import type { Texts } from '../support/texts.ts';

/** One record of every kind and the addresses of their pages. */
async function records(api: Api, household: Named) {
  const account = await api.account(household.id, 'Tagesgeld', 150_000);
  const goal = await api.goal(household.id, 'Portugal', account.id, 80_000);
  const booking = await api.booking(household.id, goal.id, 'in', 25_000);
  return { account, goal, booking };
}

/** Everything on the pages of a household that writes. */
const writeActions = (page: Page, { t }: Texts) =>
  page
    .getByRole('button', { name: t('transaction.doDeposit'), exact: true })
    .or(page.getByRole('button', { name: t('transaction.doWithdraw'), exact: true }))
    .or(page.getByRole('button', { name: t('rate.add') }))
    .or(page.getByRole('button', { name: t('account.changeBalance') }))
    .or(page.getByRole('button', { name: t('account.add') }))
    .or(page.getByRole('button', { name: t('goal.create') }))
    .or(page.getByRole('button', { name: t('common.moreActions') }));

test('a member invited to view reads everything and is offered no change', async ({
  page,
  api,
  household,
  guest,
  openAs,
  texts,
}) => {
  const { t, money } = texts;
  const { account, goal, booking } = await records(api, household);

  const link = await test.step('invite by link, view only', async () => {
    await page.goto('/household');
    await expect(page.getByRole('heading', { name: household.name })).toBeVisible();
    await page.getByRole('button', { name: t('common.moreActions') }).click();
    await page.getByRole('menuitem', { name: t('household.invite.action') }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('switch', { name: t('household.canEdit') })).not.toBeChecked();
    await sheet.getByRole('button', { name: t('household.invite.createLink') }).click();
    return sheet.getByLabel(t('household.invite.link')).inputValue();
  });

  const viewer = await openAs(guest);
  await test.step('accept it as another user', async () => {
    await viewer.goto(link);
    await expect(viewer.getByText(t('household.viewOnly'))).toBeVisible();
    await viewer.getByRole('button', { name: t('auth.invitation.join') }).click();
    await expect(viewer).not.toHaveURL(/invitation/);
  });

  const pages = [
    // Everyone chooses for themselves what the overview and the account pages show (B23).
    { path: '/', shows: money(150_000), menu: [t('view.title')] },
    { path: '/goals', shows: goal.name },
    { path: `/goals/${goal.id}`, shows: money(25_000) },
    { path: '/accounts', shows: account.name },
    { path: `/accounts/${account.id}`, shows: money(150_000), menu: [t('view.title')] },
    { path: `/transactions/${booking}`, shows: goal.name },
  ];
  for (const { path, shows, menu = [] } of pages) {
    await test.step(`compare ${path.replace(/[0-9a-f-]{36}/, ':id')}`, async () => {
      // The owner sees them: so the locator finds what the viewer must not see.
      await page.goto(path);
      await expect(page.getByText(shows).first()).toBeVisible();
      await expect(writeActions(page, texts).first()).toBeVisible();
      await viewer.goto(path);
      await expect(viewer.getByText(shows).first()).toBeVisible();
      await expect(writeActions(viewer, texts)).toHaveCount(menu.length > 0 ? 1 : 0);
      if (menu.length > 0) {
        await viewer.getByRole('button', { name: t('common.moreActions') }).click();
        await expect(viewer.getByRole('menuitem')).toHaveText(menu);
      }
    });
  }
});

test('a member of another household gets "not found" for every record', async ({
  api,
  household,
  guest,
  openAs,
  problems,
  texts: { t },
}) => {
  problems.allow(/status of 404/);
  const { account, goal, booking } = await records(api, household);
  const stranger = await openAs(guest);

  for (const path of [
    `/accounts/${account.id}`,
    `/goals/${goal.id}`,
    `/goals/${goal.id}/transactions`,
    `/transactions/${booking}`,
  ]) {
    await stranger.goto(path);
    await expect(stranger.getByText(t('error.notFound.title')).first()).toBeVisible();
    for (const secret of [account.name, goal.name, household.name]) {
      await expect(stranger.getByText(secret)).toHaveCount(0);
    }
  }

  const client = await Client.open(guest.state);
  const shared = `/households/${household.id}`;
  for (const path of [
    ...[shared, `${shared}/members`, `${shared}/invitations`, `${shared}/overview`],
    ...[`${shared}/accounts`, `${shared}/goals`, `${shared}/bookings`, `${shared}/bookings/years`],
    `${shared}/bookings/export?format=csv&lang=en`,
    ...[`/accounts/${account.id}`, `/accounts/${account.id}/goals`],
    ...[`/goals/${goal.id}`, `/goals/${goal.id}/cycles`, `/goals/${goal.id}/rates`],
    `/bookings/${booking}`,
  ]) {
    expect(await client.status(path), path).toBe(404);
  }
  await client.close();
});
