/** The most entries the API answers at once. */
const MAX_PAGE_SIZE = 100;

/** One page of a list as the API answers it, with the number of all entries. */
export interface ListPart<T> {
  items: T[];
  total: number;
}

/** The part of a list to read, from page 1 on. */
export interface Paging {
  page: number;
  pageSize: number;
}

/**
 * The first `count` entries of a list, read in parts only when the API does not answer so many at once.
 * What was added between two parts moves the others on, so an entry can come twice; it is kept once.
 * Everything else, e.g. the total, is that of the last answer.
 */
export async function firstEntries<T extends { id: string }, P extends ListPart<T>>(
  count: number,
  read: (paging: Paging) => Promise<P & ListPart<T>>,
): Promise<P> {
  const pageSize = Math.min(count, MAX_PAGE_SIZE);
  const found = new Map<string, T>();
  for (let page = 1; ; page++) {
    const part = await read({ page, pageSize });
    for (const entry of part.items) found.set(entry.id, entry);
    const asked = page * pageSize;
    if (asked >= count || asked >= part.total) {
      return { ...part, items: [...found.values()].slice(0, count) };
    }
  }
}
