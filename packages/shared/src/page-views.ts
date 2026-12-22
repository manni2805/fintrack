/**
 * The sections of the overview S01 that a user can show or hide (B23), in the order of the page.
 * The names of all sections are stored in `user_preferences.page_views`, so never rename one.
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

/** The sections of every account page S07, in the order of the page. */
export const ACCOUNT_SECTIONS = ['balance', 'details', 'goals', 'recentBookings'] as const;
export type AccountSection = (typeof ACCOUNT_SECTIONS)[number];

/** The sections of the tax exemption page S09, in the order of the page. */
export const EXEMPTION_SECTIONS = ['distribution', 'usage', 'orders'] as const;
export type ExemptionSection = (typeof EXEMPTION_SECTIONS)[number];

/** For each page with a “View” sheet, which sections are visible. */
export interface PageViews {
  home: Record<HomeSection, boolean>;
  account: Record<AccountSection, boolean>;
  exemption: Record<ExemptionSection, boolean>;
}
export type PageKey = keyof PageViews;
/** A section of one page, or without a page of any. */
export type PageSection<Page extends PageKey = PageKey> = {
  [Key in PageKey]: keyof PageViews[Key];
}[Page];

/** Only the sections to change; `null` puts the page back to its defaults (“Reset”). */
export type PageViewsUpdate = { [Page in PageKey]?: Partial<PageViews[Page]> | null };

/** The sections of each page, in the order of the page. */
export const PAGE_SECTIONS: { readonly [Page in PageKey]: readonly PageSection<Page>[] } =
  Object.freeze({
    home: HOME_SECTIONS,
    account: ACCOUNT_SECTIONS,
    exemption: EXEMPTION_SECTIONS,
  });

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
    account: Object.freeze({ balance: true, details: true, goals: true, recentBookings: true }),
    exemption: Object.freeze({ distribution: true, usage: true, orders: true }),
  });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `defaults` with what `stored` says about these sections, if it is `true` or `false`. */
function chosen<Section extends string>(
  stored: unknown,
  defaults: Readonly<Record<Section, boolean>>,
): Record<Section, boolean> {
  const sections: Record<Section, boolean> = { ...defaults };
  if (!isRecord(stored)) return sections;
  for (const section of Object.keys(defaults) as Section[]) {
    const visible = stored[section];
    if (typeof visible === 'boolean') sections[section] = visible;
  }
  return sections;
}

/**
 * The visible sections of every page in one household, with the default for each one that is missing
 * or does not fit; unknown keys are dropped. `stored` is the entry of the household in
 * `user_preferences.page_views`.
 */
export function pageViews(stored: unknown): PageViews {
  const source = isRecord(stored) ? stored : {};
  return {
    home: chosen(source['home'], DEFAULT_PAGE_VIEWS.home),
    account: chosen(source['account'], DEFAULT_PAGE_VIEWS.account),
    exemption: chosen(source['exemption'], DEFAULT_PAGE_VIEWS.exemption),
  };
}
