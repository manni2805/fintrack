// The web image serves the licence texts of what it ships (NOTICE): Lucide for FinTrack's icons and
// Angular's 3rdpartylicenses.txt for the npm packages in the bundle.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');

describe('web licence texts', () => {
  it('serves the Lucide ISC licence from public/', () => {
    const text = read('apps/web/public/licenses/lucide.txt');
    expect(text).toContain('ISC License');
    expect(text).toContain('Lucide Contributors');
    expect(text).toContain('Cole Bemis');
  });

  it('copies 3rdpartylicenses.txt of the Angular build into the served directory', () => {
    const dockerfile = read('apps/web/Dockerfile');
    expect(dockerfile).toMatch(
      /^COPY --from=build \/repo\/apps\/web\/dist\/web\/3rdpartylicenses\.txt \/usr\/share\/nginx\/html\/licenses\/3rdpartylicenses\.txt$/m,
    );
  });

  it('names both served files in NOTICE', () => {
    const notice = read('NOTICE');
    expect(notice).toContain('/licenses/lucide.txt');
    expect(notice).toContain('/licenses/3rdpartylicenses.txt');
  });
});
