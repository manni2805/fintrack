import { TestBed } from '@angular/core/testing';
import { PnToast } from '@manni2805/pane';
import {
  SHARED_ID,
  privateSummary,
  sharedSummary,
  withHouseholds,
} from '../../../testing/households';
import { http, me, provideTestApp, settle, startSession } from '../../../testing/test-app';
import { HouseholdActions } from './household-actions';

describe('HouseholdActions', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));
  afterEach(() => http().verify());

  it('offline: switches nothing and says why (ADR 0014)', async () => {
    await startSession({}, withHouseholds(me({}, 'en'), [privateSummary(), sharedSummary()]));
    const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    const toast = vi.spyOn(TestBed.inject(PnToast), 'show');
    await TestBed.inject(HouseholdActions).switchTo(SHARED_ID);
    await settle();
    http().expectNone('/api/me/preferences');
    expect(toast).toHaveBeenCalledWith(
      'You are offline. You can make changes again once you are online.',
      { tone: 'warning' },
    );
    offline.mockRestore();
  });
});
