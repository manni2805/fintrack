import { TestBed } from '@angular/core/testing';
import {
  SHARED_ID,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import { LEVEL_1, http, me, openSignedIn, provideTestApp, textOf } from '../../../testing/test-app';
import { routes } from '../../app.routes';

describe('shell and S14 More', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
  afterEach(() => http().verify());

  it('shows only the navigation entries whose pages exist', async () => {
    const { root } = await openSignedIn('/more');
    const labels = [
      ...root.querySelectorAll('.pn-tabbar button, .pn-sidebar button, .pn-sidebar a'),
    ].map((e) => textOf(e));
    expect(labels.some((l) => l.includes('More'))).toBe(true);
    expect(labels.some((l) => l.includes('Settings'))).toBe(true);
    expect(labels.some((l) => l.includes('Household'))).toBe(true);
    for (const later of ['Overview', 'Savings goals', 'Accounts', 'Tax exemption']) {
      expect(labels.some((l) => l.includes(later))).toBe(false);
    }
  });

  it('puts the app mark first in the sidebar head, so the narrow rail shows the mark, not the name', async () => {
    const { root } = await openSignedIn('/more');
    const head = root.querySelector('.pn-sidebar-head');
    const first = head?.firstElementChild;
    expect(first?.tagName.toLowerCase()).toBe('ft-app-mark');
    // FinTrack's logo: the piggy bank on an accent tile, not the Pane mark.
    const logo = first?.querySelector('.ft-app-mark');
    expect(logo?.getAttribute('role')).toBe('img');
    expect(logo?.getAttribute('aria-label')).toBe('FinTrack');
    expect(logo?.querySelector('pn-icon svg')).not.toBeNull();
    expect(first?.querySelector('rect')).toBeNull();
    // The name follows for the expanded sidebar; the mark already names the app for screen readers.
    const name = head?.children[1];
    expect(textOf(name ?? null)).toBe('FinTrack');
    expect(name?.getAttribute('aria-hidden')).toBe('true');
  });

  it('opens More as the start page, with exactly one h1 and rows for profile and settings', async () => {
    const { root } = await openSignedIn('/');
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(textOf(root.querySelector('h1'))).toBe('More');
    const lists = [...root.querySelectorAll('pn-list')].map((l) => textOf(l));
    expect(lists[0]).toContain('Test User');
    expect(lists[0]).toContain('user@example.com');
    expect(lists[1]).toContain('Household');
    expect(lists[2]).toContain('Settings');
  });

  it('shows the active household with its name under Manage in S14 More', async () => {
    const user = withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()], SHARED_ID);
    const { root } = await openSignedIn('/more', null, user);
    const row = [...root.querySelectorAll('pn-list-row')].find(
      (r) => textOf(r.querySelector('.pn-row-title')) === 'Household',
    );
    expect(textOf(row?.querySelector('.pn-row-sub'))).toBe('Wir zwei');
  });
});
