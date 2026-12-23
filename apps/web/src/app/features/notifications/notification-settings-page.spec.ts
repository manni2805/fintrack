import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ErrorCode } from '@fintrack/shared';
import { PnToast } from '@manni2805/pane/toast';
import { loadPages } from '../../../testing/load-pages';
import { preferencesWith } from '../../../testing/notifications';
import {
  LEVEL_1,
  answerCsrf,
  failWith,
  http,
  me,
  openSignedIn,
  provideTestApp,
  textOf,
} from '../../../testing/test-app';
import { routes } from '../../app.routes';

const URL = '/api/me/preferences';

describe('S19 notification settings', () => {
  loadPages(routes, 'settings', 'settings/notifications');

  beforeEach(() =>
    TestBed.configureTestingModule({ providers: provideTestApp({ routes, pageViews: 'backend' }) }),
  );
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  async function open(answer = preferencesWith(), lang: 'de' | 'en' = 'en') {
    const page = await openSignedIn('/settings/notifications', null, me({}, lang));
    http().expectOne({ method: 'GET', url: URL }).flush(answer);
    await page.refresh();
    return page;
  }
  const sections = (root: HTMLElement) =>
    [...root.querySelectorAll('section')].map((section) => ({
      title: textOf(section.querySelector('h2')),
      rows: [...section.querySelectorAll('pn-list-row')].map((row) =>
        textOf(row.querySelector('.pn-row-title')),
      ),
    }));
  const switchOf = (root: HTMLElement, label: string) =>
    root.querySelector<HTMLButtonElement>(`button[role="switch"][aria-label="${label}"]`);
  const selectOf = (root: HTMLElement, label: string) =>
    root.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`);

  it('shows the groups with a switch per kind and the lead times of the reminders', async () => {
    const { root } = await open();
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(textOf(root.querySelector(LEVEL_1))).toBe('Notifications');
    expect(sections(root)).toEqual([
      { title: 'Savings rates', rows: ['Before the deposit', 'Remind', 'Paid in'] },
      { title: 'Savings goals', rows: ['Coming due', 'Remind', 'Reached'] },
      {
        title: 'Tax exemption and household',
        rows: ['Tax exemption 80% used', 'Members and rights'],
      },
      { title: 'Accounts', rows: ['Check balance'] },
    ]);
    expect(switchOf(root, 'Savings rates: Before the deposit')?.getAttribute('aria-checked')).toBe(
      'true',
    );
    const rateLead = selectOf(root, 'Savings rates: Remind');
    expect([...(rateLead?.options ?? [])].map(textOf)).toEqual([
      '1 day before',
      '3 days before',
      '7 days before',
    ]);
    expect(rateLead?.value).toBe('1');
    expect(selectOf(root, 'Savings goals: Remind')?.value).toBe('7');
  });

  it('is in German as well', async () => {
    const { root } = await open(preferencesWith(), 'de');
    expect(sections(root).map(({ title }) => title)).toEqual([
      'Sparraten',
      'Sparziele',
      'Freistellung und Haushalt',
      'Konten',
    ]);
    expect(switchOf(root, 'Sparziele: Erreicht')).not.toBeNull();
  });

  it('hides the lead time of a reminder that is off', async () => {
    const { root } = await open(preferencesWith({ goalDue: { on: false, lead: 3 } }));
    expect(selectOf(root, 'Savings goals: Remind')).toBeNull();
    expect(switchOf(root, 'Savings goals: Coming due')?.getAttribute('aria-checked')).toBe('false');
  });

  it('saves a switch at once, only its key', async () => {
    const { root, refresh } = await open();
    switchOf(root, 'Savings goals: Reached')?.click();
    await refresh();
    expect(switchOf(root, 'Savings goals: Reached')?.getAttribute('aria-checked')).toBe('false');
    await answerCsrf();
    const patch = http().expectOne({ method: 'PATCH', url: URL });
    expect(patch.request.body).toEqual({ notifications: { goalReached: false } });
    patch.flush(preferencesWith({ goalReached: false }));
    await refresh();
    expect(switchOf(root, 'Savings goals: Reached')?.getAttribute('aria-checked')).toBe('false');
  });

  it('saves the notice about a tax exemption order like the other switches', async () => {
    const { root, refresh } = await open();
    const control = () => switchOf(root, 'Tax exemption and household: Tax exemption 80% used');
    expect(control()?.getAttribute('aria-checked')).toBe('true');
    control()?.click();
    await refresh();
    await answerCsrf();
    const patch = http().expectOne({ method: 'PATCH', url: URL });
    expect(patch.request.body).toEqual({ notifications: { exemption80: false } });
    patch.flush(preferencesWith({ exemption80: false }));
    await refresh();
    expect(control()?.getAttribute('aria-checked')).toBe('false');
  });

  it('saves the household activity like the other switches', async () => {
    const { root, refresh } = await open();
    switchOf(root, 'Tax exemption and household: Members and rights')?.click();
    await refresh();
    await answerCsrf();
    const patch = http().expectOne({ method: 'PATCH', url: URL });
    expect(patch.request.body).toEqual({ notifications: { householdActivity: false } });
    patch.flush(preferencesWith({ householdActivity: false }));
    await refresh();
    expect(
      switchOf(root, 'Tax exemption and household: Members and rights')?.getAttribute(
        'aria-checked',
      ),
    ).toBe('false');
  });

  it('sends a reminder whole, with its lead time', async () => {
    const { root, refresh } = await open();
    switchOf(root, 'Savings rates: Before the deposit')?.click();
    await refresh();
    expect(selectOf(root, 'Savings rates: Remind')).toBeNull();
    await answerCsrf();
    const patch = http().expectOne({ method: 'PATCH', url: URL });
    expect(patch.request.body).toEqual({ notifications: { rateReminder: { on: false, lead: 1 } } });
    patch.flush(preferencesWith({ rateReminder: { on: false, lead: 1 } }));
    await refresh();
  });

  it('saves a lead time', async () => {
    const { root, refresh } = await open();
    const select = selectOf(root, 'Savings goals: Remind');
    if (!select) throw new Error('no select');
    select.value = '3';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await refresh();
    await answerCsrf();
    const patch = http().expectOne({ method: 'PATCH', url: URL });
    expect(patch.request.body).toEqual({ notifications: { goalDue: { on: true, lead: 3 } } });
    patch.flush(preferencesWith({ goalDue: { on: true, lead: 3 } }));
    await refresh();
    expect(selectOf(root, 'Savings goals: Remind')?.value).toBe('3');
  });

  it('turns a switch back when saving fails, says why and keeps the focus', async () => {
    const { root, refresh } = await open();
    const shown = vi.spyOn(TestBed.inject(PnToast), 'show');
    const reached = switchOf(root, 'Savings goals: Reached');
    reached?.focus();
    reached?.click();
    await refresh();
    await answerCsrf();
    failWith({ method: 'PATCH', url: URL }, 500, ErrorCode.INTERNAL_ERROR);
    await refresh();
    expect(switchOf(root, 'Savings goals: Reached')?.getAttribute('aria-checked')).toBe('true');
    expect(shown.mock.calls[0]?.[0]).toMatch(/^Not saved: /);
    expect(shown.mock.calls[0]?.[1]).toEqual({ tone: 'danger' });
    expect(document.activeElement).toBe(switchOf(root, 'Savings goals: Reached'));
  });

  it('disables the switches offline, with the banner that says why', async () => {
    const { root, refresh } = await open();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await refresh();
    expect(textOf(root.querySelector('pn-banner'))).toContain('You are offline');
    const controls = [
      ...root.querySelectorAll<HTMLButtonElement | HTMLSelectElement>(
        'button[role="switch"], select',
      ),
    ];
    expect(controls.length).toBeGreaterThan(0);
    expect(controls.every((control) => control.disabled)).toBe(true);
  });

  it('offers a retry when the settings cannot be read', async () => {
    const page = await openSignedIn('/settings/notifications', null, me({}, 'en'));
    failWith(URL, 500, ErrorCode.INTERNAL_ERROR);
    await page.refresh();
    expect(page.root.querySelector('pn-banner')?.getAttribute('tone')).toBe('danger');
    page.root.querySelector<HTMLButtonElement>('pn-banner button')?.click();
    http().expectOne(URL).flush(preferencesWith());
    await page.refresh();
    expect(sections(page.root)).toHaveLength(4);
  });

  it('leads Back to the settings, where a row leads here', async () => {
    const { root, refresh } = await open();
    const router = TestBed.inject(Router);
    root.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click();
    await refresh();
    expect(router.url).toBe('/settings');
    const row = [...root.querySelectorAll<HTMLButtonElement>('button.pn-row')].find(
      (button) => textOf(button.querySelector('.pn-row-title')) === 'Notifications',
    );
    row?.click();
    await refresh();
    expect(router.url).toBe('/settings/notifications');
    http().expectOne(URL).flush(preferencesWith());
  });
});
