import { TestBed } from '@angular/core/testing';
import { provideTestApp } from '../../../testing/test-app';
import { GoalFormat, type GoalView } from './goal-view';

describe('GoalFormat', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: provideTestApp() }));

  // The percent is the one of goalProgress(): rounded down, so 100 % means reached, and never more.
  it.each([
    [0, 40000, '0%', 0],
    [1, 40000, '0%', 0.000025],
    [25000, 40000, '62%', 0.625],
    [39999, 40000, '99%', 0.999975],
    [40000, 40000, '100%', 1],
    [50000, 40000, '100%', 1],
    [99_999_999_999, 99_999_999_999, '100%', 1],
  ])('%i of %i cents → %s, the bar at %d', (savedCents, targetCents, percent, share) => {
    const goal: GoalView = {
      id: 'g',
      name: 'Goal',
      icon: 'car',
      dueDate: null,
      savedCents,
      targetCents,
    };
    expect(TestBed.inject(GoalFormat).texts(goal)).toMatchObject({ percent, share });
  });
});
