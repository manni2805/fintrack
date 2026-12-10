import { TestBed } from '@angular/core/testing';
import { LEVEL_1, http, openSignedIn, provideTestApp, textOf } from '../../../testing/test-app';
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
    for (const later of ['Overview', 'Savings goals', 'Accounts', 'Tax exemption', 'Household']) {
      expect(labels.some((l) => l.includes(later))).toBe(false);
    }
  });

  it('opens More as the start page, with exactly one h1 and rows for profile and settings', async () => {
    const { root } = await openSignedIn('/');
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(textOf(root.querySelector('h1'))).toBe('More');
    const lists = [...root.querySelectorAll('pn-list')].map((l) => textOf(l));
    expect(lists[0]).toContain('Test User');
    expect(lists[0]).toContain('user@example.com');
    expect(lists[1]).toContain('Settings');
  });
});
