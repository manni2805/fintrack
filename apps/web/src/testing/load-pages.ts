import type { Route, Routes } from '@angular/router';

/**
 * Loads the pages behind these paths of `routes` before the first test of the file, together with the shell around
 * them. Pages are lazy: the first test that opens one would load and compile its files within its own time limit, and
 * every later one would still ask Vitest's main process for them, which takes longer than `settle()` waits when the
 * computer is busy. Used by specs only.
 */
export function loadPages(routes: Routes, ...paths: string[]): void {
  // How long this takes says nothing about the app, only about the computer, so it has more time than a test.
  beforeAll(async () => {
    const missing = new Set(paths);
    await load(routes, '', missing);
    if (missing.size) throw new Error(`no page at "${[...missing].join('", "')}"`);
  }, 30_000);
}

/** Loads what `missing` names and takes it out of there; tells whether there was anything. */
async function load(routes: Routes, parent: string, missing: Set<string>): Promise<boolean> {
  const found = await Promise.all(
    routes.map(async (route) => {
      const path = [parent, route.path].filter(Boolean).join('/');
      const wanted = route.children
        ? await load(route.children, path, missing)
        : missing.delete(path);
      if (wanted) await loadPage(route);
      return wanted;
    }),
  );
  return found.includes(true);
}

/** The router asks the route for its page in every test, so the route keeps it. */
async function loadPage(route: Route): Promise<void> {
  if (!route.loadComponent) return;
  const page = route.loadComponent();
  await page;
  route.loadComponent = () => page;
}
