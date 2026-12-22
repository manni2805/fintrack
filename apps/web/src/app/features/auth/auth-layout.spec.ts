import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { LEVEL_1, http, openPage, provideTestApp, settle, textOf } from '../../../testing/test-app';
import { loadPages } from '../../../testing/load-pages';
import { routes } from '../../app.routes';

describe('layout of the pages before the sign-in', () => {
  loadPages(routes, 'welcome', 'login', 'register', 'forgot-password');
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp({ routes }) }));
  afterEach(() => http().verify());

  it.each([
    ['/login', 'Sign in'],
    ['/register', 'Create account'],
    ['/forgot-password', 'Reset password'],
  ])('%s has the large title below Back, and no bar', async (url, title) => {
    const { root } = await openPage(url);
    const heading = root.querySelector('.ft-auth ft-auth-header h1');
    expect(textOf(heading)).toBe(title);
    expect(heading?.classList).toContain('t-title-1');
    expect(root.querySelectorAll(LEVEL_1)).toHaveLength(1);
    expect(root.querySelector('ft-page-header')).toBeNull();
    const back = root.querySelector('button[aria-label="Back"]');
    expect(back?.compareDocumentPosition(heading as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('A03 greets below the title', async () => {
    const { root } = await openPage('/login');
    expect(textOf(root.querySelector('ft-auth-header h1 + p'))).toBe('Good to see you.');
  });

  it('goes back', async () => {
    const { root, refresh } = await openPage('/login');
    root.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.click();
    await refresh();
    await settle();
    expect(TestBed.inject(Router).url).toBe('/welcome');
  });
});
