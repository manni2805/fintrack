import { Location } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import type { NotificationListResponse } from '@fintrack/shared';
import { notificationInfo, notificationList } from '../../../testing/notifications';
import { http, me, openSignedIn, provideTestApp, textOf } from '../../../testing/test-app';
import { routes } from '../../app.routes';
import { NotificationBell } from './notification-bell';

@Component({
  imports: [NotificationBell],
  template: '<ft-notification-bell />',
})
class Host {}

const unread = (count: number): NotificationListResponse =>
  notificationList(
    Array.from({ length: count }, (_, i) => notificationInfo({ id: `n${i}` })),
    count,
  );

describe('Notification bell', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    http().verify();
  });

  const setUp = (notifications: NotificationListResponse) =>
    TestBed.configureTestingModule({
      providers: provideTestApp({
        notifications,
        routes: [{ path: 'here', component: Host }, ...routes],
      }),
    });
  const bell = (root: ParentNode) =>
    root.querySelector<HTMLButtonElement>('ft-notification-bell button');

  it('is a button without a badge while nothing is unread', async () => {
    setUp(unread(0));
    const { root } = await openSignedIn('/here');
    expect(bell(root)?.getAttribute('aria-label')).toBe('Notifications');
    expect(root.querySelector('.pn-count')).toBeNull();
  });

  it('shows the unread count and says it in its name', async () => {
    setUp(unread(3));
    const { root } = await openSignedIn('/here');
    expect(textOf(root.querySelector('.pn-count'))).toBe('3');
    expect(bell(root)?.getAttribute('aria-label')).toBe('Notifications, 3 unread');
  });

  it('names the number the badge shows from ten on', async () => {
    setUp(unread(12));
    const { root } = await openSignedIn('/here');
    expect(textOf(root.querySelector('.pn-count'))).toBe('9+');
    expect(bell(root)?.getAttribute('aria-label')).toBe('Notifications, 9+ unread');
  });

  it('is in German as well', async () => {
    setUp(unread(2));
    const { root } = await openSignedIn('/here', null, me({}, 'de'));
    expect(bell(root)?.getAttribute('aria-label')).toBe('Mitteilungen, 2 ungelesen');
  });

  it('opens S18, whose Back leads to the page it was on', async () => {
    setUp(unread(1));
    const { root, refresh } = await openSignedIn('/here');
    bell(root)?.click();
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/notifications');
    expect(TestBed.inject(Location).getState()).toMatchObject({ fromPage: true });
  });

  it('gets the focus again when Back on S18 returns to its page', async () => {
    setUp(unread(1));
    const { root, refresh } = await openSignedIn('/accounts');
    bell(root)?.focus();
    bell(root)?.click();
    await refresh();
    http()
      .match('/api/notifications')
      .forEach((request) => request.flush(unread(1)));
    await refresh();
    root.querySelector<HTMLButtonElement>('ft-page-header button[aria-label="Back"]')?.click();
    await refresh();
    expect(TestBed.inject(Router).url).toBe('/accounts');
    expect(document.activeElement).toBe(bell(root));
  });

  it.each([
    ['S01', '/'],
    ['S06', '/accounts'],
  ])('comes first in the icon group of the header of %s', async (_, url) => {
    setUp(unread(1));
    const { root } = await openSignedIn(url);
    const group = root.querySelector('ft-page-header pn-icon-group');
    expect(group?.firstElementChild?.matches('ft-notification-bell')).toBe(true);
    expect(group?.querySelectorAll('.pn-icbtn-plain').length).toBe(
      group?.querySelectorAll('.pn-icbtn').length,
    );
  });
});
