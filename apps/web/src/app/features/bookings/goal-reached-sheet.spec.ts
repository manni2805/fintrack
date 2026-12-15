import { TestBed } from '@angular/core/testing';
import type { GoalInfo } from '@fintrack/shared';
import { goalInfo } from '../../../testing/accounts';
import { openSheet } from '../../../testing/households';
import { button, click, me, provideTestApp, startSession, textOf } from '../../../testing/test-app';
import { SessionService } from '../../core/auth/session.service';
import { GoalReachedSheet } from './goal-reached-sheet';

describe('B08 goal reached', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));
  afterEach(() => vi.restoreAllMocks());

  async function open(goal: Partial<GoalInfo> = {}) {
    await startSession({}, me({}, 'en'));
    return openSheet<'payOut'>(GoalReachedSheet, goalInfo({ savedCents: 241_050, ...goal }));
  }

  it('congratulates with the name and what is saved', async () => {
    const { sheet } = await open();
    const text = textOf(sheet);
    for (const part of ['Urlaub Portugal', '€2,410.50', 'You’ve saved the full amount.']) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain('restarts');
    expect(sheet.querySelector('pn-icon')).not.toBeNull();
  });

  it('says that a repeating goal starts again after the payout', async () => {
    const { sheet } = await open({ repeatRule: { type: 'yearly' } });
    expect(textOf(sheet)).toContain('After the payout, the goal automatically restarts at €0.00.');
  });

  it.each([
    ['Pay out now', 'payOut'],
    ['Pay out later', undefined],
  ])('“%s” closes it', async (label, result) => {
    const { sheet, ref } = await open();
    click(sheet, label);
    await expect(ref.closed).resolves.toBe(result);
  });

  it('cannot pay out offline, and says why', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { sheet } = await open();
    const payOut = button(sheet, 'Pay out now');
    expect(payOut?.disabled).toBe(true);
    const hint = sheet.querySelector(`#${payOut?.getAttribute('aria-describedby')}`);
    expect(textOf(hint)).toContain('You are offline.');
    expect(button(sheet, 'Pay out later')?.disabled).toBe(false);
  });

  it('closes when the session ends', async () => {
    const { ref } = await open();
    TestBed.inject(SessionService).endLocally();
    await expect(ref.closed).resolves.toBeUndefined();
  });
});
