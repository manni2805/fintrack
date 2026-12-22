import type { BrowserContext, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { isKeptEndpoint, keyOf } from '../../apps/web/src/app/core/offline/offline-endpoints.ts';
import { type Api, clientAddress, type Named } from '../support/api.ts';
import { password } from '../support/environment.ts';
import { expect, test } from '../support/fixtures.ts';
import type { Texts } from '../support/texts.ts';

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

/** The network stays, but nothing answers behind the proxy (tools/e2e-proxy.mjs). */
async function reachable(context: BrowserContext, isReachable: boolean) {
  await context.setExtraHTTPHeaders({
    'X-Forwarded-For': clientAddress(),
    ...(isReachable ? {} : { 'X-E2E-Unreachable': '1' }),
  });
}

/** Everything the app keeps on this device for offline reading. */
const kept = (page: Page) =>
  page.evaluate(async () => {
    const result = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('failed'));
      });
    const found: unknown[] = [];
    for (const { name } of await indexedDB.databases()) {
      if (!name?.startsWith('fintrack')) continue;
      const database = await result(indexedDB.open(name));
      for (const store of database.objectStoreNames) {
        found.push(...(await result(database.transaction(store).objectStore(store).getAll())));
      }
      database.close();
    }
    return JSON.stringify(found);
  });

/**
 * Everything the open page has read is on the device. The app stores an answer just after it shows it,
 * so a test that leaves the page or cuts the connection at the first sight of a text can be faster.
 */
async function stored(page: Page) {
  await page.waitForLoadState('networkidle');
  const asked = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .map(({ name }) => new URL(name))
      .map(({ pathname, search }) => pathname + search),
  );
  const keys = asked.filter((url) => isKeptEndpoint(url.split('?')[0] ?? '')).map(keyOf);
  expect(keys).not.toEqual([]);
  await expect
    .poll(async () => {
      const found = await kept(page);
      return keys.filter((key) => !found.includes(`"key":${JSON.stringify(key)}`));
    })
    .toEqual([]);
}

async function signIn(page: Page, email: string, { t }: Texts) {
  await page.goto('/login');
  await page.getByLabel(t('auth.field.email')).fill(email);
  await page.getByLabel(t('auth.field.password'), { exact: true }).fill(password());
  await page.getByRole('button', { name: t('auth.signIn') }).click();
  await expect(page).toHaveURL('/');
  // The account may have another language than the project.
  await expect(page.getByRole('navigation').first()).toBeVisible();
}

async function signOut(page: Page, { t }: Texts) {
  await page.goto('/profile');
  await page
    .getByRole('button', { name: t('auth.signOut'), exact: true })
    .last()
    .click();
  const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
  await dialog.getByRole('button', { name: t('auth.signOut') }).click();
  await expect(page.getByText(t('auth.signedOut')).first()).toBeVisible();
}

test.beforeEach(({ problems }) => {
  // What the browser and Angular's service worker say about a request without a connection, and the
  // proxy about one without a server.
  problems.allow(/ERR_INTERNET_DISCONNECTED/, /status of 50[24]/);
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
  await stored(page);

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
    await expect(page.getByText(t('offline.title'), { exact: true })).toBeVisible();
    await expect(page.getByText(money(25_000)).first()).toBeVisible();
    await expect(deposit).toBeDisabled();
  });

  await context.setOffline(false);
  await expect(page.getByText(t('offline.title'), { exact: true })).toHaveCount(0);
  await expect(deposit).toBeEnabled();
});

test('without a connection, pages seen before open again', async ({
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
  await stored(page);
  // S02, S06 and S09, each with something that only its data shows.
  const pages = [
    ['/goals', goal.name],
    ['/accounts', account.name],
    ['/exemption', t('empty.exemptionShared.title')],
  ] as const;
  for (const [url, text] of pages) {
    await page.goto(url);
    await expect(page.getByText(text).first()).toBeVisible();
    await stored(page);
  }

  await context.setOffline(true);
  for (const [url, text] of [['/', money(150_000)] as const, ...pages]) {
    await page.goto(url);
    await page.reload();
    await expect(page.getByText(t('offline.title'), { exact: true })).toBeVisible();
    await expect(page.getByText(text).first()).toBeVisible();
  }

  await page.goto(`/accounts/${account.id}`);
  await expect(page.getByText(t('offline.notAvailable.title'))).toBeVisible();
  await page
    .getByRole('button', { name: t('common.back'), exact: true })
    .last()
    .click();
  await expect(page).toHaveURL('/accounts');
});

test('with a network but without FinTrack, pages are read from the device until it answers', async ({
  page,
  context,
  api,
  household,
  texts: { t, money },
}) => {
  const { goal } = await savings(api, household);
  await page.goto('/');
  await installed(page);
  await page.goto(`/goals/${goal.id}`);
  await expect(page.getByText(money(25_000)).first()).toBeVisible();
  await stored(page);

  await reachable(context, false);
  await page.reload();
  await expect(page.getByText(t('offline.unreachable.title'), { exact: true })).toBeVisible();
  await expect(page.getByText(money(25_000)).first()).toBeVisible();
  const deposit = page.getByRole('button', { name: t('transaction.doDeposit'), exact: true });
  await expect(deposit).toBeDisabled();

  // Meanwhile somebody saves more elsewhere.
  await api.booking(household.id, goal.id, 'in', 5_000);
  await reachable(context, true);
  await expect(page.getByText(t('offline.unreachable.title'))).toHaveCount(0, { timeout: 40_000 });
  await expect(page.getByText(money(30_000)).first()).toBeVisible();
  await expect(deposit).toBeEnabled();
});

test.describe('on a shared device', () => {
  test.use({ signedIn: false });

  test('nothing is left after signing out, also not for the next user', async ({
    page,
    context,
    api,
    owner,
    guest,
    household,
    texts,
  }) => {
    const { t, money } = texts;
    // The guest is a member of other households of the owner, so nothing here may exist there too.
    const account = await api.account(household.id, `Konto ${randomUUID()}`, 137_731);
    const goal = await api.goal(household.id, `Ziel ${randomUUID()}`, account.id, 80_000);
    const isPrivate = [account.name, goal.name, household.name, owner.email, money(137_731)];
    const nothingPrivate = async () => {
      for (const text of isPrivate) await expect(page.getByText(text)).toHaveCount(0);
      const found = await kept(page);
      for (const text of isPrivate) expect(found).not.toContain(text);
    };
    await signIn(page, owner.email, texts);
    await installed(page);
    await expect(page.getByText(money(137_731))).toBeVisible();
    await page.goto('/accounts');
    await expect(page.getByText(account.name)).toBeVisible();
    await expect.poll(() => kept(page)).toContain(account.name);

    await signOut(page, texts);
    await expect.poll(() => kept(page)).toBe('[]');
    await context.setOffline(true);
    await page.goto('/');
    await expect(page.getByText(t('auth.unavailable.title'))).toBeVisible();
    await nothingPrivate();

    await context.setOffline(false);
    await signIn(page, guest.email, texts);
    await expect.poll(() => kept(page)).toContain(guest.name);
    await context.setOffline(true);
    for (const url of ['/', '/goals', `/goals/${goal.id}`]) {
      await page.goto(url);
      await expect(page.getByRole('navigation').first()).toBeVisible();
      await nothingPrivate();
    }
  });
});
