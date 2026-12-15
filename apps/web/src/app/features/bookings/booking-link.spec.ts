import { Location } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTestApp, settle } from '../../../testing/test-app';
import { BookingLink } from './booking-link';

@Component({ template: '' })
class Page {}

describe('BookingLink', () => {
  let router: Router;
  let link: BookingLink;
  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: provideTestApp({
        routes: ['accounts', 'transactions', 'transactions/:id', 'goals/:id/transactions'].map(
          (path) => ({ path, component: Page }),
        ),
      }),
    });
    await RouterTestingHarness.create('/accounts');
    router = TestBed.inject(Router);
    router.setUpLocationChangeListener();
    link = TestBed.inject(BookingLink);
  });
  const route = () => {
    let current: ActivatedRoute = router.routerState.root;
    while (current.firstChild) current = current.firstChild;
    return current;
  };

  it('opens the list of all transactions with a filter, and one goal’s', async () => {
    link.openList({ accountId: ['a1'] });
    await settle();
    expect(router.url).toBe('/transactions?accountId=a1');
    link.openGoalList('g1');
    await settle();
    expect(router.url).toBe('/goals/g1/transactions');
  });

  it('changes the filters without a step in the history, so that Back leaves at once', async () => {
    link.openList();
    await settle();
    link.changeQuery(route(), { type: 'in' });
    await settle();
    link.changeQuery(route(), { type: 'in', page: 3 });
    await settle();
    expect(router.url).toBe('/transactions?type=in&page=3');
    await link.leave('/goals/elsewhere/transactions');
    expect(router.url).toBe('/accounts');
  });

  it('remembers once which booking was opened, for the way back', async () => {
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(420);
    link.openList({ type: 'in' });
    await settle();
    expect(link.takeOpened()).toBeNull();
    link.open('b7');
    await settle();
    expect(router.url).toBe('/transactions/b7');
    await link.leave('/accounts');
    expect(router.url).toBe('/transactions?type=in');
    expect(link.takeOpened()).toEqual({ id: 'b7', scrollY: 420 });
    expect(link.takeOpened()).toBeNull();
    // The list still knows the page it was reached from.
    await link.leave('/goals/elsewhere/transactions');
    expect(router.url).toBe('/accounts');
    vi.restoreAllMocks();
  });

  it('keeps the filters open through a change and on the way back', async () => {
    link.openList();
    await settle();
    expect(link.filtersOpen()).toBe(false);
    link.keepFiltersOpen(true);
    link.changeQuery(route(), { type: 'in' });
    await settle();
    link.open('b7');
    await settle();
    expect(link.filtersOpen()).toBe(false);
    await link.leave('/accounts');
    expect(link.filtersOpen()).toBe(true);
    expect(link.takeOpened()?.id).toBe('b7');
    expect(link.filtersOpen()).toBe(true);
  });

  it('goes to the given page after a direct visit', async () => {
    TestBed.inject(Location).replaceState('/transactions');
    await router.navigateByUrl('/transactions', { replaceUrl: true });
    await link.leave('/accounts');
    expect(router.url).toBe('/accounts');
  });
});
