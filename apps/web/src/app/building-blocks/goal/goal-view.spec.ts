import { goalPercent, goalShare } from './goal-view';

describe('goalShare', () => {
  it.each([
    [0, 40000, 0],
    [25000, 40000, 0.625],
    [40000, 40000, 1],
    [50000, 40000, 1],
    [-100, 40000, 0],
  ])('%i of %i cents → %d (between 0 and 1)', (saved, target, share) => {
    expect(goalShare(saved, target)).toBe(share);
  });

  it('is full for a target of zero once something is saved', () => {
    expect(goalShare(0, 0)).toBe(0);
    expect(goalShare(1, 0)).toBe(1);
  });
});

describe('goalPercent', () => {
  it.each([
    [0, 40000, 0],
    [25000, 40000, 0.62],
    [39999, 40000, 0.99],
    [40000, 40000, 1],
    [50000, 40000, 1.25],
    [1, 40000, 0],
    [99_999_999_999, 99_999_999_999, 1],
  ])('%i of %i cents → %d (whole percent, rounded down)', (saved, target, ratio) => {
    expect(goalPercent(saved, target)).toBe(ratio);
  });
});
