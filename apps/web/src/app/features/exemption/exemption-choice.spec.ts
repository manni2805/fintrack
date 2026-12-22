import { AUTUMN, NOW, alex, mia, sam, yearInfo } from '../../../testing/exemption';
import { chooseHolder, chooseYear, holderChoices, yearChoices } from './exemption-choice';

const PERSONS = [alex, sam, mia];

describe('holderChoices()', () => {
  it('lists the holders with years and the persons without one, the user first', () => {
    const years = [yearInfo(2025, [mia]), yearInfo(2025, [alex]), yearInfo(2026, [alex])];
    const choices = holderChoices(PERSONS, years);
    expect(choices.map(({ id }) => id)).toEqual(['holder-alex', sam.id, 'holder-mia']);
    expect(choices.map(({ own }) => own)).toEqual([true, false, false]);
    expect(choices[0]?.years.map(({ taxYear }) => taxYear)).toEqual([2025, 2026]);
    expect(choices[1]).toMatchObject({ assessment: 'single', persons: [sam], years: [] });
  });

  it('lists a couple once and none of its two persons again', () => {
    const choices = holderChoices(PERSONS, [yearInfo(2026, [alex, sam])]);
    expect(choices.map(({ id }) => id)).toEqual(['holder-alex-sam', mia.id]);
    expect(choices[0]).toMatchObject({ own: true, assessment: 'joint', persons: [alex, sam] });
  });

  it('lists somebody alone and in a couple when both have years', () => {
    const choices = holderChoices(PERSONS, [
      yearInfo(2026, [sam, alex]),
      yearInfo(2025, [sam]),
      yearInfo(2025, [alex]),
    ]);
    expect(choices.map(({ id }) => id)).toEqual([
      'holder-alex',
      'holder-sam-alex',
      'holder-sam',
      mia.id,
    ]);
  });

  it('names the persons as the list of persons does, after one was renamed', () => {
    const renamed = { ...sam, name: 'Samira' };
    const [couple] = holderChoices([alex, renamed], [yearInfo(2026, [alex, sam])]);
    expect(couple?.persons).toEqual([alex, renamed]);
  });
});

describe('yearChoices()', () => {
  const of = (now: Date, ...years: ReturnType<typeof yearInfo>[]) => {
    const choices = holderChoices(PERSONS, years);
    return (id: string) => yearChoices(chooseHolder(choices, id, 2026), years, now);
  };

  it('has the years with data and the current one', () => {
    const years = of(NOW, yearInfo(2023), yearInfo(2025), yearInfo(2025, [mia]));
    expect(years('holder-alex')).toEqual([2023, 2025, 2026]);
    expect(years('holder-mia')).toEqual([2025, 2026]);
    expect(years(sam.id)).toEqual([2026]);
  });

  it('has the next year from 1 October in Berlin on', () => {
    expect(of(AUTUMN)(alex.id)).toEqual([2026, 2027]);
    expect(of(new Date('2026-09-30T21:59:00Z'))(alex.id)).toEqual([2026]);
    expect(of(new Date('2026-09-30T22:01:00Z'))(alex.id)).toEqual([2026, 2027]);
  });

  it('takes the current year from Berlin, not from the device', () => {
    expect(of(new Date('2026-12-31T22:59:00Z'))(alex.id)).toEqual([2026, 2027]);
    expect(of(new Date('2026-12-31T23:01:00Z'))(alex.id)).toEqual([2027]);
  });

  it('leaves out a year that a person has with another holder', () => {
    const years = of(AUTUMN, yearInfo(2025), yearInfo(2026, [alex, sam]));
    // Alone, Alex has no 2026: it would look empty although there are joint orders.
    expect(years('holder-alex')).toEqual([2025, 2027]);
    expect(years('holder-alex-sam')).toEqual([2026, 2027]);
  });
});

describe('chooseHolder()', () => {
  const years = [
    yearInfo(2024, [alex]),
    yearInfo(2026, [alex, sam]),
    yearInfo(2025, [mia]),
    yearInfo(2026, [mia]),
  ];
  const choices = holderChoices(PERSONS, years);

  it('takes the holder of the address', () => {
    expect(chooseHolder(choices, 'holder-mia', 2026)?.id).toBe('holder-mia');
  });

  it('finds a person by their own id also once they have a holder', () => {
    expect(chooseHolder(choices, mia.id, 2026)?.id).toBe('holder-mia');
  });

  it.each([null, '', 'nobody', sam.id])('falls back to the user’s own holder for %j', (asked) => {
    expect(chooseHolder(choices, asked, 2026)?.id).toBe('holder-alex-sam');
  });

  it('takes the own holder that has the year, else the one with the newest year', () => {
    expect(chooseHolder(choices, null, 2024)?.id).toBe('holder-alex');
    expect(chooseHolder(choices, null, 2027)?.id).toBe('holder-alex-sam');
  });

  it('has nobody without persons', () => {
    expect(chooseHolder([], null, 2026)).toBeNull();
  });
});

describe('chooseYear()', () => {
  it.each([
    ['2025', 2025],
    [null, 2026],
    ['', 2026],
    ['2031', 2026],
    ['2025.0', 2026],
    [' 2025', 2026],
    ['abc', 2026],
  ])('reads %j as %i', (asked, year) => {
    expect(chooseYear([2025, 2026, 2027], asked, NOW)).toBe(year);
  });

  it('takes the nearest year before when the current one is not there, else the first', () => {
    expect(chooseYear([2024, 2025, 2027], null, NOW)).toBe(2025);
    expect(chooseYear([2027], null, NOW)).toBe(2027);
  });
});
