import {
  type PageViews,
  type PageViewsUpdate,
  type PreferencesResponse,
  pageViews,
} from '@fintrack/shared';
import type { EntityManager } from 'typeorm';

/** `user_preferences.page_views`: by household and page, only the sections the user chose. */
type StoredViews = Record<string, Record<string, object>>;

/** The views as the answer has them: for each of these households, whatever else is stored. */
export const viewsOfHouseholds = (
  stored: unknown,
  householdIds: readonly string[],
): PreferencesResponse['pageViews'] =>
  Object.fromEntries(
    householdIds.map((id) => [id, pageViews((stored as StoredViews | undefined)?.[id])]),
  );

/** The sections that were sent: in a DTO every field exists, and is undefined when it was not. */
const sent = (sections: object | null | undefined): object =>
  Object.fromEntries(Object.entries(sections ?? {}).filter(([, visible]) => visible !== undefined));

/** `stored` with the sections of `changes`; a page that is `null` goes, as does one without any. */
function merged(
  stored: Record<string, object> = {},
  changes: PageViewsUpdate,
): Record<string, object> {
  const pages = Object.keys({ ...stored, ...changes }) as (keyof PageViews)[];
  return Object.fromEntries(
    pages
      .filter((page) => changes[page] !== null)
      .map((page) => [page, { ...stored[page], ...sent(changes[page]) }] as const)
      .filter(([, sections]) => Object.keys(sections).length > 0),
  );
}

/**
 * Merges the changes into the stored views, under the lock of the row: two devices that change
 * different sections at the same time keep both. Leaving a household does not touch the views, so the
 * entries of households the user is no longer in go here; no answer shows them before.
 */
export async function storePageViews(
  manager: EntityManager,
  userId: string,
  changes: ReadonlyMap<string, PageViewsUpdate>,
): Promise<void> {
  const [row] = (await manager.query(
    'SELECT page_views FROM user_preferences WHERE user_id = $1 FOR UPDATE',
    [userId],
  )) as { page_views: StoredViews }[];
  const members = (await manager.query(
    'SELECT household_id FROM household_member WHERE user_id = $1',
    [userId],
  )) as { household_id: string }[];
  const views = Object.fromEntries(
    members
      .map(({ household_id: id }) => {
        const stored = row?.page_views[id];
        return [id, merged(stored, changes.get(id) ?? {})] as const;
      })
      .filter(([, pages]) => Object.keys(pages).length > 0),
  );
  await manager.query(
    'UPDATE user_preferences SET page_views = $2::jsonb, updated_at = now() WHERE user_id = $1',
    [userId, JSON.stringify(views)],
  );
}
