import { MAX_SAVED_CENTS } from '@fintrack/shared';
import { type Entry, rebalance, signedCents } from './balance';

const deposit = (amountCents: number): Entry => ({ type: 'in', amountCents });
const payout = (amountCents: number): Entry => ({ type: 'out', amountCents });

describe('the saved amount of a goal after a booking', () => {
  it('counts a deposit and takes a withdrawal away', () => {
    expect([signedCents(deposit(500)), signedCents(payout(500))]).toEqual([500, -500]);
  });

  // The same rules as the API, which stays the authority (data model: derived values).
  it.each<[string, number, Entry | null, Entry | null, ReturnType<typeof rebalance>]>([
    ['a new deposit', 1_000, null, deposit(500), { savedCents: 1_500 }],
    ['a withdrawal of everything', 1_000, null, payout(1_000), { savedCents: 0 }],
    [
      'a withdrawal of too much',
      1_000,
      null,
      payout(1_001),
      {
        savedCents: -1,
        problem: { code: 'WITHDRAWAL_EXCEEDS_SAVED', params: { maxCents: 1_000 } },
      },
    ],
    ['a higher deposit', 1_000, deposit(400), deposit(600), { savedCents: 1_200 }],
    [
      'a higher withdrawal, which could take its old amount as well',
      1_000,
      payout(400),
      payout(1_401),
      {
        savedCents: -1,
        problem: { code: 'WITHDRAWAL_EXCEEDS_SAVED', params: { maxCents: 1_400 } },
      },
    ],
    ['a deposit lowered to what was withdrawn', 100, deposit(400), deposit(300), { savedCents: 0 }],
    [
      'a deposit lowered below what was withdrawn',
      100,
      deposit(400),
      deposit(299),
      { savedCents: -1, problem: { code: 'DEPOSIT_ALREADY_WITHDRAWN', params: { minCents: 300 } } },
    ],
    [
      'a deposit that leaves, though some of it was withdrawn',
      100,
      deposit(400),
      null,
      {
        savedCents: -300,
        problem: { code: 'DEPOSIT_ALREADY_WITHDRAWN', params: { minCents: 300 } },
      },
    ],
    [
      'a deposit that becomes a withdrawal',
      1_000,
      deposit(400),
      payout(601),
      { savedCents: -1, problem: { code: 'WITHDRAWAL_EXCEEDS_SAVED', params: { maxCents: 600 } } },
    ],
    [
      'a withdrawal that leaves a full goal',
      MAX_SAVED_CENTS,
      payout(1),
      null,
      { savedCents: MAX_SAVED_CENTS + 1, problem: { code: 'SAVED_TOO_HIGH', params: {} } },
    ],
  ])('%s', (_, saved, removed, added, expected) => {
    expect(rebalance(saved, removed, added)).toEqual(expected);
  });
});
