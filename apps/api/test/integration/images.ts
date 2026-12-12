// Container images of the integration tests, pinned by digest like every other image (CLAUDE.md
// rule 4). images.unit.spec.ts fails if one of them is no longer pinned or applied.
import { readFileSync } from 'node:fs';

/**
 * Ryuk, the container Testcontainers starts to remove the test containers even when the run is
 * killed. Same version as the default of the installed Testcontainers, pinned by digest; Dependabot
 * does not see it, so update it together with Testcontainers.
 */
export const RYUK_IMAGE =
  'testcontainers/ryuk:0.14.0@sha256:7c1a8a9a47c780ed0f983770a662f80deb115d95cce3e2daa3d12115b8cd28f0';

/** The pinned PostgreSQL image of compose.dev.yaml (`postgres:<version>@sha256:<digest>`). */
export function postgresImage(): string {
  const compose = readFileSync(new URL('../../../../compose.dev.yaml', import.meta.url), 'utf8');
  const match = /^\s*image:\s*(postgres:\S+@sha256:[0-9a-f]{64})\s*$/m.exec(compose);
  if (!match?.[1]) throw new Error('compose.dev.yaml has no pinned postgres image');
  return match[1];
}

/** The pinned Mailpit image of compose.dev.yaml: the mail tests use the development mail catcher. */
export function mailpitImage(): string {
  const compose = readFileSync(new URL('../../../../compose.dev.yaml', import.meta.url), 'utf8');
  const match = /^\s*image:\s*(axllent\/mailpit:\S+@sha256:[0-9a-f]{64})\s*$/m.exec(compose);
  if (!match?.[1]) throw new Error('compose.dev.yaml has no pinned mailpit image');
  return match[1];
}

/** Makes Testcontainers pull the pinned Ryuk image; it reads the variable when it starts Ryuk. */
export function pinTestcontainersImages(env: Record<string, string | undefined>): void {
  env['RYUK_CONTAINER_IMAGE'] = RYUK_IMAGE;
}
