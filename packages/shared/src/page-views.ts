/**
 * The sections of the overview S01 that a user can show or hide (B23), in the order of the page.
 * Stored in `user_preferences.page_views`, so never rename one.
 */
export const HOME_SECTIONS = [
  'keyFigures',
  'goalsDue',
  'recentBookings',
  'depositsPerMonth',
  'savedOverTime',
  'ratesPerMonth',
] as const;
export type HomeSection = (typeof HOME_SECTIONS)[number];

/** For each page with a “View” sheet, which sections are visible. The account and exemption pages follow. */
export interface PageViews {
  home: Record<HomeSection, boolean>;
}
export type PageKey = keyof PageViews;

/** Only the sections to change; `null` puts the page back to its defaults (“Reset”). */
export type PageViewsUpdate = { [Page in PageKey]?: Partial<PageViews[Page]> | null };

/** What is visible while the user chose nothing. */
export const DEFAULT_PAGE_VIEWS: Readonly<{ [Page in PageKey]: Readonly<PageViews[Page]> }> =
  Object.freeze({
    home: Object.freeze({
      keyFigures: true,
      goalsDue: true,
      recentBookings: true,
      depositsPerMonth: false,
      savedOverTime: false,
      ratesPerMonth: false,
    }),
  });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The visible sections of every page in one household, with the default for each one that is missing
 * or does not fit; unknown keys are dropped. `stored` is the entry of the household in
 * `user_preferences.page_views`.
 */
export function pageViews(stored: unknown): PageViews {
  const source = isRecord(stored) && isRecord(stored['home']) ? stored['home'] : {};
  const home = { ...DEFAULT_PAGE_VIEWS.home };
  for (const section of HOME_SECTIONS) {
    const visible = source[section];
    if (typeof visible === 'boolean') home[section] = visible;
  }
  return { home };
}
