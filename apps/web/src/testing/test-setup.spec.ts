import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { http, provideTestApp, settle } from './test-app';

/** What src/test-setup.ts does so that a test that fails stays the only one. */
describe('Test setup', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));
  afterEach(() => http().verify());

  describe('after a test whose `afterEach` fails', () => {
    it.fails('leaves a request, a spy, a fake clock and an overlay behind', () => {
      vi.useFakeTimers();
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      document.body.append(document.createElement('dialog'));
      TestBed.inject(HttpClient).get('/api/config').subscribe();
    });

    it('starts the next one clean', () => {
      http().expectNone('/api/config');
      expect(vi.isFakeTimers()).toBe(false);
      expect(navigator.onLine).toBe(true);
      expect(document.querySelector('dialog')).toBeNull();
    });
  });

  describe('after a test that ran into its time limit', () => {
    const steps: string[] = [];
    let goOn: () => void;

    it.fails('is abandoned while it waits', { timeout: 20 }, async () => {
      await new Promise<void>((resolve) => (goOn = resolve));
      steps.push('went on');
      await settle();
      steps.push('disturbs the next test');
    });

    it('stops the code of that test at its next helper', async () => {
      goOn();
      await settle(10);
      expect(steps).toEqual(['went on']);
    });
  });
});
