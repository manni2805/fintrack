import { TestBed } from '@angular/core/testing';
import { isTimeZone } from '@fintrack/shared';
import { provideTestApp } from '../../../testing/test-app';
import { LanguageService } from '../../i18n/language.service';
import { TIME_ZONE_REGIONS, TimeZones, findTimeZones, utcOffset } from './time-zones';

const WINTER = new Date('2026-12-14T09:00:00Z');
const SUMMER = new Date('2027-07-01T09:00:00Z');

describe('time zones', () => {
  function service(language: 'de' | 'en' = 'en') {
    TestBed.configureTestingModule({ providers: provideTestApp() });
    TestBed.inject(LanguageService).use(language);
    return TestBed.inject(TimeZones);
  }

  it.each([
    ['Europe/Berlin', WINTER, 'UTC+1'],
    ['Europe/Berlin', SUMMER, 'UTC+2'],
    ['Asia/Kathmandu', WINTER, 'UTC+5:45'],
    ['America/St_Johns', WINTER, 'UTC−3:30'],
    ['UTC', WINTER, 'UTC+0'],
  ])('says how far %s is from UTC at %s: %s', (name, at, offset) => {
    expect(utcOffset(name, at)).toBe(offset);
  });

  it.each([
    ['Asia/Tokyo', 'Tokio', 'Tokyo'],
    ['Asia/Calcutta', 'Kolkata (Kalkutta)', 'Kolkata (Calcutta)'],
    ['America/New_York', 'New York', 'New York'],
    ['America/Indiana/Knox', 'Knox, Indiana', 'Knox, Indiana'],
    ['UTC', 'UTC', 'UTC'],
  ])('names %s “%s” in German and “%s” in English', (name, german, english) => {
    const zones = service('de');
    expect(zones.city(name)).toBe(german);
    TestBed.inject(LanguageService).use('en');
    expect(zones.city(name)).toBe(english);
  });

  it('offers every time zone of the browser once, by place, and those asked for', () => {
    const names = Intl.supportedValuesOf('timeZone');
    const options = service().options(WINTER, ['Asia/Kolkata', 'Mars/Olympus_Mons']);
    const offered = options.map(({ name }) => name);
    expect(new Set(offered).size).toBe(offered.length);
    expect(offered).toEqual(expect.arrayContaining([...names, 'UTC', 'Asia/Kolkata']));
    expect(offered).not.toContain('Mars/Olympus_Mons');
    const cities = options.map(({ city }) => city);
    expect(cities).toEqual([...cities].sort(new Intl.Collator('en-GB').compare));
    // The API takes each of them.
    expect(offered.filter((name) => !isTimeZone(name))).toEqual([]);
  });

  it('puts them into regions, with a name for each', () => {
    const zones = service('de');
    const used = new Set(zones.options(WINTER).map(({ region }) => region));
    expect([...used].sort()).toEqual([...TIME_ZONE_REGIONS].sort());
    expect(TIME_ZONE_REGIONS.map((region) => zones.region(region)).join()).not.toContain(
      'timeZone.',
    );
    expect(zones.option('Etc/GMT', WINTER).region).toBe('other');
  });

  it.each([
    ['wien', 'Europe/Vienna'],
    ['vienna', 'Europe/Vienna'],
    ['ZURICH', 'Europe/Zurich'],
    ['new york', 'America/New_York'],
    ['sao paulo', 'America/Sao_Paulo'],
    ['asien utc+9 tok', 'Asia/Tokyo'],
    ['utc-3:30', 'America/St_Johns'],
  ])('finds “%s”', (text, name) => {
    const zones = service('de');
    const found = findTimeZones(zones.options(WINTER), text, (region) => zones.region(region));
    expect(found.map((option) => option.name)).toContain(name);
    expect(found.length).toBeLessThan(5);
  });

  it('finds everything without a text and nothing for a place that is not there', () => {
    const options = service().options(WINTER);
    expect(findTimeZones(options, '  ', String)).toHaveLength(options.length);
    expect(findTimeZones(options, 'atlantis', String)).toEqual([]);
  });
});
