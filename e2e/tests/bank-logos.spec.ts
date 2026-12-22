import type { Page } from '@playwright/test';
import { expect, test } from '../support/fixtures.ts';

const ACCOUNT = 'Tagesgeld';

/** A plain square drawn by the browser: no logo of a bank belongs into the repository. */
async function drawnImage(page: Page) {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no canvas');
    context.fillStyle = 'teal';
    context.fillRect(0, 0, 64, 64);
    return canvas.toDataURL('image/png').split(',')[1] ?? '';
  });
  return { name: 'square.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
}

const row = (page: Page, name: string) =>
  page.locator('pn-list-row').filter({ has: page.getByText(name, { exact: true }) });

/** The picture has arrived and could be drawn; a broken one gives way to the initials. */
async function expectLogo(page: Page, name: string) {
  const picture = row(page, name).locator('img');
  await expect(picture).toBeVisible();
  await expect
    .poll(() => picture.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBe(128);
}

async function expectInitials(page: Page, name: string, initials: string) {
  await expect(row(page, name).locator('pn-avatar')).toHaveText(initials);
  await expect(row(page, name).locator('img')).toHaveCount(0);
}

test('an own bank logo is shown to everyone in the household until it is removed', async ({
  page,
  api,
  household,
  guest,
  openAs,
  texts: { t },
}) => {
  await api.account(household.id, ACCOUNT, 150_000, 'ing');
  const link = await api.invite(household.id, false);
  const sheet = page.getByRole('dialog', { name: 'ING', exact: true });

  await test.step('a manager uploads it', async () => {
    await page.goto('/settings');
    await page.getByRole('button', { name: t('banks.title') }).click();
    await expect(page.getByText(t('banks.about', { name: household.name }))).toBeVisible();
    await expectInitials(page, 'ING', 'I');
    await row(page, 'ING').getByRole('button').click();
    const picker = page.waitForEvent('filechooser');
    await sheet.getByRole('button', { name: t('banks.upload') }).click();
    await (await picker).setFiles(await drawnImage(page));
    await expect(sheet.getByRole('button', { name: t('banks.replace') })).toBeVisible();
    await expect(sheet.getByRole('img', { name: 'ING' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  });

  await test.step('it is in the lists', async () => {
    await expectLogo(page, 'ING');
    await page.goto('/accounts');
    await expectLogo(page, ACCOUNT);
  });

  const viewer = await openAs(guest);
  await test.step('a member who may only view sees it and has no action', async () => {
    await viewer.goto(link);
    await viewer.getByRole('button', { name: t('auth.invitation.join') }).click();
    await expect(viewer).not.toHaveURL(/invitation/);
    await viewer.goto('/accounts');
    await expectLogo(viewer, ACCOUNT);
    await viewer.goto('/settings/banks');
    await expectLogo(viewer, 'ING');
    await expect(viewer.getByText(t('banks.managersOnly'))).toBeVisible();
    await expect(viewer.locator('pn-list-row').getByRole('button')).toHaveCount(0);
  });

  await test.step('removing it brings the initials back', async () => {
    await page.goto('/settings/banks');
    await row(page, 'ING').getByRole('button').click();
    await sheet.getByRole('button', { name: t('banks.remove.action') }).click();
    await page
      .getByRole('dialog', { name: t('banks.remove.title', { bank: 'ING' }) })
      .or(page.getByRole('alertdialog'))
      .getByRole('button', { name: t('banks.remove.action') })
      .click();
    await expect(sheet.getByRole('button', { name: t('banks.upload') })).toBeVisible();
    await page.keyboard.press('Escape');
    await expectInitials(page, 'ING', 'I');
    await viewer.goto('/accounts');
    await expectInitials(viewer, ACCOUNT, 'I');
  });
});
