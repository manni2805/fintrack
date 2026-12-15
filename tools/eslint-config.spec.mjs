// Proves the rules of eslint.config.mjs that enforce architecture decisions, by linting small
// fixtures with the real configuration.
import { ESLint } from 'eslint';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const eslint = new ESLint({ cwd: root });

/** Lints `code` as if it were the file `filePath` (relative to the repository root). */
async function lint(code, filePath) {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, filePath) });
  return result.messages;
}

const component = (metadata) => `import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'ft-probe',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '',
${metadata}
})
export class Probe {}
`;

const restricted = (messages) => messages.filter((m) => m.ruleId === 'no-restricted-syntax');

describe('ESLint: no component styles in apps/web (ADR 0021)', () => {
  it.each([
    ['styles as an array', "  styles: ['.ft-probe { color: red; }'],"],
    ['styles as a string', "  styles: '.ft-probe { color: red; }',"],
    ['styleUrl', "  styleUrl: './probe.css',"],
    ['styleUrls', "  styleUrls: ['./probe.css'],"],
    ['a quoted key', "  'styles': ['.ft-probe { color: red; }'],"],
  ])('fails on %s', async (_, metadata) => {
    const messages = restricted(await lint(component(metadata), 'apps/web/src/app/probe.ts'));
    expect(messages).toHaveLength(1);
    expect(messages[0].message).toMatch(/ADR 0021/);
    expect(messages[0].severity).toBe(2);
  });

  it('accepts a component without styles', async () => {
    expect(await lint(component(''), 'apps/web/src/app/probe.ts')).toEqual([]);
  });

  it('does not touch a styles property outside @Component metadata', async () => {
    const code = "export const theme = { styles: ['a'], styleUrl: 'b' };\n";
    expect(restricted(await lint(code, 'apps/web/src/app/probe.ts'))).toEqual([]);
  });

  it('applies only to the web app', async () => {
    const code = component("  styles: ['.x { color: red; }'],");
    expect(restricted(await lint(code, 'apps/api/src/probe.ts'))).toEqual([]);
  });
});

describe('ESLint: Pane from its entry points in apps/web (initial bundle)', () => {
  const imports = (messages) => messages.filter((m) => m.ruleId === 'no-restricted-imports');
  const barrel = "import { PnButton } from '@manni2805/pane';\nexport const probe = PnButton;\n";

  it('fails on the barrel @manni2805/pane in app code', async () => {
    const messages = imports(await lint(barrel, 'apps/web/src/app/probe.ts'));
    expect(messages).toHaveLength(1);
    expect(messages[0].message).toMatch(/@manni2805\/pane\/button/);
    expect(messages[0].severity).toBe(2);
  });

  it('accepts an entry point', async () => {
    const code =
      "import { PnButton } from '@manni2805/pane/button';\nexport const probe = PnButton;\n";
    expect(imports(await lint(code, 'apps/web/src/app/probe.ts'))).toEqual([]);
  });

  it('leaves specs and other packages alone', async () => {
    expect(imports(await lint(barrel, 'apps/web/src/app/probe.spec.ts'))).toEqual([]);
    expect(imports(await lint(barrel, 'apps/api/src/probe.ts'))).toEqual([]);
  });
});
