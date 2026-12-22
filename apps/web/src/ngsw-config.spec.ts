import { type Config, Generator } from '@angular/service-worker/config';
import ngswConfig from '../ngsw-config.json';

/** What the service worker reads from the generated `ngsw.json`. */
interface Manifest {
  navigationUrls: { positive: boolean; regex: string }[];
  assetGroups: { name: string; urls: string[]; patterns: string[] }[];
  dataGroups?: { patterns: string[] }[];
}

/** Built files by name only; for most tests none, as only the patterns matter there. */
const built = (...files: string[]) => ({
  list: () => Promise.resolve(files),
  read: () => Promise.resolve(''),
  hash: () => Promise.resolve(''),
  write: () => Promise.resolve(),
});

const manifest = (...files: string[]) =>
  new Generator(built(...files), '/').process(ngswConfig as Config) as Promise<Manifest>;

/** Whether the worker answers a navigation to `path` with the app (`index.html`). */
function servesApp({ navigationUrls }: Manifest, path: string): boolean {
  const matches = (positive: boolean) =>
    navigationUrls
      .filter((spec) => spec.positive === positive)
      .some(({ regex }) => new RegExp(regex).test(path));
  return matches(true) && !matches(false);
}

const EXPORT = '/api/households/0190a1b2-0000-7000-8000-000000000001/bookings/export';

describe('ngsw-config.json', () => {
  it('lets the download of an export through to the API', async () => {
    // A download link is a navigation; without the exclusion the worker would answer index.html.
    expect(servesApp(await manifest(), EXPORT)).toBe(false);
    expect(servesApp(await manifest(), '/api/health')).toBe(false);
  });

  it('still answers the routes of the app', async () => {
    expect(servesApp(await manifest(), '/households/1/bookings')).toBe(true);
    expect(servesApp(await manifest(), '/')).toBe(true);
  });

  it('keeps the manifest and the icons as part of a version, so that an update brings new ones', async () => {
    const { assetGroups } = await manifest(
      '/manifest.webmanifest',
      '/favicon.ico',
      '/icons/icon-192.png',
      '/icons/icon.svg',
      '/index.html',
    );
    const urls = Object.fromEntries(assetGroups.map(({ name, urls }) => [name, urls]));
    expect(urls['app']).toEqual(['/index.html', '/manifest.webmanifest']);
    expect(urls['assets']).toEqual(['/favicon.ico', '/icons/icon-192.png', '/icons/icon.svg']);
  });

  it('caches no response of the API', async () => {
    const { assetGroups, dataGroups = [] } = await manifest();
    const patterns = [...assetGroups, ...dataGroups].flatMap((group) => group.patterns);
    expect(patterns.filter((pattern) => new RegExp(pattern).test(EXPORT))).toEqual([]);
    expect(dataGroups).toEqual([]);
  });
});
