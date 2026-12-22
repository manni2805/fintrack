import { TestBed } from '@angular/core/testing';
import { FakeUpdates } from '../../../testing/updates';
import { CLOCK } from '../clock';
import { AppUpdate } from './app-update';

const HOUR = 60 * 60_000;

describe('AppUpdate', () => {
  let updates: FakeUpdates;
  let now: number;
  let visibility: DocumentVisibilityState;

  beforeEach(() => {
    updates = new FakeUpdates();
    now = Date.UTC(2026, 11, 22, 12);
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    TestBed.configureTestingModule({
      providers: [updates.providers, { provide: CLOCK, useValue: () => new Date(now) }],
    });
  });
  afterEach(() => vi.restoreAllMocks());

  const comeBack = () => {
    visibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
  };

  it('knows of a new version once it is downloaded, not before', () => {
    const update = TestBed.inject(AppUpdate);
    updates.versionUpdates.next({ type: 'VERSION_DETECTED', version: { hash: 'new' } });
    expect(update.state()).toBeNull();
    updates.ready();
    expect(update.state()).toBe('ready');
    expect(updates.reload).not.toHaveBeenCalled();
  });

  it('forgets it when the user wants it later, until the next one', () => {
    const update = TestBed.inject(AppUpdate);
    updates.ready();
    update.later();
    expect(update.state()).toBeNull();
    updates.ready();
    expect(update.state()).toBe('ready');
  });

  it('says that the app is broken, whatever comes after', () => {
    const update = TestBed.inject(AppUpdate);
    updates.break();
    updates.ready();
    expect(update.state()).toBe('broken');
    expect(updates.reload).not.toHaveBeenCalled();
  });

  it('looks for a new version when it comes back, at most once per hour', () => {
    TestBed.inject(AppUpdate);
    // The service worker looks for one itself when the app starts.
    comeBack();
    expect(updates.checkForUpdate).not.toHaveBeenCalled();
    now += HOUR;
    comeBack();
    comeBack();
    expect(updates.checkForUpdate).toHaveBeenCalledTimes(1);
    now += HOUR - 1;
    comeBack();
    expect(updates.checkForUpdate).toHaveBeenCalledTimes(1);
    now += 1;
    comeBack();
    expect(updates.checkForUpdate).toHaveBeenCalledTimes(2);
  });

  it('is not put off for long by a clock that was set back', () => {
    TestBed.inject(AppUpdate);
    now -= 48 * HOUR;
    comeBack();
    expect(updates.checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it('takes a check that fails for no new version', async () => {
    const update = TestBed.inject(AppUpdate);
    updates.checkForUpdate.mockRejectedValue(new Error('offline'));
    now += HOUR;
    comeBack();
    await Promise.resolve();
    expect(update.state()).toBeNull();
  });

  it('does not reload while a sheet or a dialog is open', () => {
    const update = TestBed.inject(AppUpdate);
    const layer = document.createElement('div');
    layer.className = 'pn-layer';
    document.body.append(layer);
    update.reload();
    expect(updates.reload).not.toHaveBeenCalled();
    layer.remove();
    update.reload();
    expect(updates.reload).toHaveBeenCalledTimes(1);
  });

  it('does nothing without a service worker', () => {
    updates.isEnabled = false;
    TestBed.inject(AppUpdate);
    now += HOUR;
    comeBack();
    expect(updates.checkForUpdate).not.toHaveBeenCalled();
    expect(updates.versionUpdates.observed).toBe(false);
  });
});
