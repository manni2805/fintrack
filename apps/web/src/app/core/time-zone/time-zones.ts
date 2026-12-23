import { Injectable, inject } from '@angular/core';
import { DEFAULT_TIME_ZONE, isTimeZone } from '@fintrack/shared';
import { TranslocoService } from '@jsverse/transloco';
import { PnI18n } from '@manni2805/pane/core';
import { MINUS } from '../format/money';

/** The regions of the IANA names, in the order of the choice; every other name is `other`. */
export const TIME_ZONE_REGIONS = [
  'Europe',
  'Africa',
  'America',
  'Asia',
  'Australia',
  'Atlantic',
  'Indian',
  'Pacific',
  'Arctic',
  'Antarctica',
  'other',
] as const;
export type TimeZoneRegion = (typeof TIME_ZONE_REGIONS)[number];

/** A time zone as the app shows it. */
export interface TimeZoneOption {
  /** The IANA name, e.g. `Asia/Tokyo`. */
  name: string;
  region: TimeZoneRegion;
  /** The place in the active language: `Tokio` / `Tokyo`. */
  city: string;
  /** How far it is from UTC at a moment, with the summer time of then: `UTC+9`. */
  offset: string;
}

export const regionOf = (name: string): TimeZoneRegion => {
  const first = name.split('/')[0] as TimeZoneRegion;
  return name.includes('/') && TIME_ZONE_REGIONS.includes(first) ? first : 'other';
};

/** `UTC+9`, `UTC−3:30` or `UTC+0`. */
export function utcOffset(name: string, now: Date): string {
  const text = new Intl.DateTimeFormat('en-US', { timeZone: name, timeZoneName: 'shortOffset' })
    .formatToParts(now)
    .find(({ type }) => type === 'timeZoneName')?.value;
  // Some browsers write “GMT”, others “GMT+0”.
  return (text ?? 'GMT').replace(/^GMT$/, 'GMT+0').replace('GMT', 'UTC').replace('-', MINUS);
}

/** Letters without case and accents, so that “sao paulo” finds São Paulo and “utc-3” finds UTC−3. */
const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replaceAll(MINUS, '-')
    .replaceAll('_', ' ')
    .toLowerCase();

/** Those that contain every word of the text in the place, the region, the IANA name or the offset. */
export function findTimeZones(
  options: readonly TimeZoneOption[],
  text: string,
  regionName: (region: TimeZoneRegion) => string,
): TimeZoneOption[] {
  const words = plain(text).split(/\s+/).filter(Boolean);
  return options.filter(({ name, region, city, offset }) => {
    const all = plain(`${city} ${regionName(region)} ${name} ${offset}`);
    return words.every((word) => all.includes(word));
  });
}

/**
 * The time zones to choose from and how they are called (ADR 0032). The list is the one of the
 * browser, so the app can compute with everything it offers. Browsers know only the English IANA
 * names, some of them old (`Asia/Calcutta`); `timeZone.city` of the translation files has the usual
 * name where it differs.
 */
@Injectable({ providedIn: 'root' })
export class TimeZones {
  private readonly pane = inject(PnI18n);
  private readonly transloco = inject(TranslocoService);

  /** The time zone of the device. */
  device(): string {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  }

  /** The name of the place; reading Pane's language makes a template follow a switch. */
  city(name: string): string {
    const key = `timeZone.city.${name}`;
    const texts = this.transloco.getTranslation(this.pane.lang());
    if (key in texts) return texts[key] as string;
    const [first = name, ...rest] = name.split('/');
    // `America/Indiana/Knox` → “Knox, Indiana”
    return (rest.length > 0 ? rest.reverse() : [first]).join(', ').replaceAll('_', ' ');
  }

  region(region: TimeZoneRegion): string {
    return this.transloco.translate(`timeZone.regions.${region}`, {}, this.pane.lang());
  }

  option(name: string, now: Date): TimeZoneOption {
    return {
      name,
      region: regionOf(name),
      city: this.city(name),
      offset: utcOffset(name, now),
    };
  }

  /** Every time zone of the browser and `also`, by place; names it does not know are left out. */
  options(now: Date, also: readonly string[] = []): TimeZoneOption[] {
    const { compare } = new Intl.Collator(this.pane.locale());
    const names = [...Intl.supportedValuesOf('timeZone'), 'UTC', DEFAULT_TIME_ZONE, ...also];
    return [...new Set(names)]
      .filter(isTimeZone)
      .map((name) => this.option(name, now))
      .sort((a, b) => compare(a.city, b.city));
  }
}
