import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ConfigResponse, MeResponse } from '@fintrack/shared';
import { newDevice, onDevice, removeDevice, withoutDatabases } from '../../../testing/offline';
import { me } from '../../../testing/test-app';
import { CLOCK } from '../clock';
import { OfflineCache } from './offline-cache';
import { MAX_ENTRIES, MAX_ENTRY_SIZE, MAX_PER_LIST, MAX_TOTAL_SIZE } from './offline-store';

const CONFIG: ConfigResponse = {
  setupRequired: false,
  registrationMode: 'invite',
  mailEnabled: false,
  localMfa: 'optional',
  pushEnabled: false,
  vapidPublicKey: null,
};
const A = me({ name: 'Ann' });
const B = me({ id: '99999999-9999-4999-8999-999999999999', name: 'Ben' });
const LIST = '/api/households';

describe('OfflineCache', () => {
  let now: number;

  beforeEach(() => {
    newDevice();
    now = Date.parse('2026-12-22T10:00:00Z');
  });
  afterEach(removeDevice);

  /** The cache of another tab: the same database and the same `localStorage`. */
  const tab = () =>
    Injector.create({
      parent: TestBed.inject(Injector),
      providers: [{ provide: OfflineCache }, { provide: CLOCK, useValue: () => new Date(now) }],
    }).get(OfflineCache);

  const signIn = (cache: OfflineCache, user: MeResponse) =>
    cache.claim(user, CONFIG, cache.ticket(), true);
  const find = (cache: OfflineCache, key = LIST) => cache.find(cache.lease, key);

  it('gives back what was kept, with its time', async () => {
    const cache = tab();
    signIn(cache, A);
    cache.keep(cache.lease, LIST, [{ name: 'Holiday' }]);
    now += 5_000;
    expect(await find(cache)).toEqual({ body: [{ name: 'Holiday' }], at: now - 5_000 });
    expect(await find(cache, `${LIST}?page=2`)).toBeNull();
  });

  it('keeps nothing for nobody', async () => {
    const cache = tab();
    cache.keep(cache.lease, LIST, ['x']);
    expect(await onDevice()).not.toContain('x"');
    expect(await find(cache)).toBeNull();
  });

  describe('with two tabs', () => {
    it('signing out in one empties the store for both, and the other cannot fill it again', async () => {
      const [one, two] = [tab(), tab()];
      signIn(one, A);
      signIn(two, A);
      const held = two.lease;
      two.keep(held, LIST, ['before']);
      expect(await find(two)).not.toBeNull();
      expect(await find(one)).not.toBeNull();
      await one.clear();
      expect(await two.find(held, LIST)).toBeNull();
      two.keep(held, LIST, ['after']);
      expect(await onDevice()).toBe('[[],[],[]]');
      // Its session check still succeeds, e.g. after a sign-out without a connection.
      two.claim(A, CONFIG, two.ticket(), false);
      two.keep(two.lease, LIST, ['again']);
      expect(await onDevice()).toBe('[[],[],[]]');
    });

    it('a check that was sent before the sign-out in the other tab claims nothing', async () => {
      const [one, two] = [tab(), tab()];
      signIn(one, A);
      const ticket = two.ticket();
      await one.clear();
      two.claim(A, CONFIG, ticket, true);
      expect(await onDevice()).toBe('[[],[],[]]');
    });

    it('the tab of the last user neither reads nor writes once another one signed in', async () => {
      const [one, two] = [tab(), tab()];
      signIn(one, A);
      one.keep(one.lease, LIST, ['of Ann']);
      await one.clear();
      const held = two.lease;
      signIn(one, B);
      one.keep(one.lease, LIST, ['of Ben']);
      two.claim(A, CONFIG, two.ticket(), false);
      two.keep(two.lease, LIST, ['of Ann again']);
      expect(await find(two)).toBeNull();
      expect(await two.find(held, LIST)).toBeNull();
      expect(await find(one)).toMatchObject({ body: ['of Ben'] });
      expect(await onDevice()).not.toContain('Ann');
    });

    it('goes on in both after one has switched the household', async () => {
      const [one, two] = [tab(), tab()];
      signIn(one, A);
      signIn(two, A);
      one.keep(one.lease, LIST, ['old']);
      one.changeHousehold();
      await find(one);
      expect(await find(two)).toBeNull();
      two.keep(two.lease, LIST, ['late']);
      expect(await onDevice()).not.toContain('late');
      two.claim(A, CONFIG, two.ticket(), false);
      two.keep(two.lease, LIST, ['new']);
      expect(await find(two)).not.toBeNull();
      expect(await find(one)).toMatchObject({ body: ['new'] });
    });

    it('notices rights that the other tab has read', async () => {
      const [one, two] = [tab(), tab()];
      signIn(one, A);
      signIn(two, A);
      await find(two);
      const changed = { ...A, activeMembership: { ...A.activeMembership!, shareGoals: false } };
      one.claim(changed, CONFIG, one.ticket(), false);
      await find(one);
      two.keep(two.lease, LIST, ['with old rights']);
      expect(await onDevice()).not.toContain('old rights');
    });
  });

  describe('limits', () => {
    const filled = async (count: number, key: (i: number) => string, body: unknown = 1) => {
      const cache = tab();
      signIn(cache, A);
      for (let i = 0; i < count; i++) {
        now += 1;
        cache.keep(cache.lease, key(i), body);
      }
      const found = await Promise.all(
        Array.from({ length: count }, async (_, i) => (await find(cache, key(i))) !== null),
      );
      return { first: found.indexOf(true), kept: found.filter(Boolean).length };
    };

    it('keeps the newest pages and filters of a list', async () => {
      const result = await filled(MAX_PER_LIST + 3, (i) => `${LIST}?page=${i}`);
      expect(result).toEqual({ first: 3, kept: MAX_PER_LIST });
    });

    it('keeps the newest answers of all', async () => {
      const result = await filled(MAX_ENTRIES + 2, (i) => `/api/goals/${i}`);
      expect(result).toEqual({ first: 2, kept: MAX_ENTRIES });
    });

    it('keeps the newest answers up to their size together', async () => {
      const body = 'x'.repeat(MAX_ENTRY_SIZE - 10);
      const fit = Math.floor(MAX_TOTAL_SIZE / (MAX_ENTRY_SIZE - 8));
      const result = await filled(fit + 1, (i) => `/api/goals/${i}`, body);
      expect(result).toEqual({ first: 1, kept: fit });
    });

    it('does not keep one huge answer, nor the older one in its place', async () => {
      const cache = tab();
      signIn(cache, A);
      cache.keep(cache.lease, LIST, 'small');
      cache.keep(cache.lease, LIST, 'x'.repeat(MAX_ENTRY_SIZE));
      expect(await find(cache)).toBeNull();
    });
  });

  it('removes the answers of an address and below it, but no neighbour', async () => {
    const cache = tab();
    signIn(cache, A);
    for (const key of ['/api/goals/1', '/api/goals/1/rates?x=1', '/api/goals/10']) {
      cache.keep(cache.lease, key, key);
    }
    cache.remove(cache.lease, '/api/goals/1');
    expect(await find(cache, '/api/goals/1')).toBeNull();
    expect(await find(cache, '/api/goals/1/rates?x=1')).toBeNull();
    expect(await find(cache, '/api/goals/10')).not.toBeNull();
  });

  it('does not show data without its epoch, e.g. after the site data was deleted in part', async () => {
    const cache = tab();
    signIn(cache, A);
    await find(cache);
    localStorage.clear();
    expect(await tab().open()).toBeNull();
    expect(await onDevice()).toBe('[[],[],[]]');
  });

  it('does not wait for a database that never answers', async () => {
    const real = window.indexedDB;
    Object.defineProperty(window, 'indexedDB', {
      value: { open: () => ({}) },
      configurable: true,
    });
    vi.useFakeTimers();
    try {
      const opened = tab().open();
      await vi.advanceTimersByTimeAsync(3_000);
      expect(await opened).toBeNull();
    } finally {
      vi.useRealTimers();
      Object.defineProperty(window, 'indexedDB', { value: real, configurable: true });
    }
  });

  it('deletes the database itself when it cannot be emptied', async () => {
    const cache = tab();
    signIn(cache, A);
    await find(cache);
    const open = vi.spyOn(window.indexedDB, 'open').mockImplementation(() => {
      throw new DOMException('damaged', 'UnknownError');
    });
    await tab().clear();
    open.mockRestore();
    expect(await window.indexedDB.databases()).toEqual([]);
  });

  it('works as if nothing were kept where the browser refuses its database', async () => {
    await withoutDatabases(async () => {
      const cache = tab();
      signIn(cache, A);
      cache.keep(cache.lease, LIST, ['x']);
      expect(await find(cache)).toBeNull();
      expect(await cache.open()).toBeNull();
      await cache.clear();
    });
  });
});
