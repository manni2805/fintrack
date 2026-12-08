// Writes or checks docs/reference/api/openapi.json (`pnpm api:openapi`, `pnpm api:openapi:check`).
// Runs from the build output: node dist/openapi/generate.js write|check
import 'reflect-metadata';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOpenApiDocument, diffOpenApi, serializeOpenApi } from './openapi.js';

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const outputFile = path.join(repositoryRoot, 'docs', 'reference', 'api', 'openapi.json');
const relativeOutput = path.relative(repositoryRoot, outputFile).split(path.sep).join('/');

/** The API is versioned with FinTrack: the version of the root package.json. */
function fintrackVersion(): string {
  const pkg = JSON.parse(readFileSync(path.join(repositoryRoot, 'package.json'), 'utf8')) as {
    version: string;
  };
  return pkg.version;
}

async function main(mode: string | undefined): Promise<number> {
  if (mode !== 'write' && mode !== 'check') {
    process.stderr.write('Usage: generate <write|check>\n');
    return 2;
  }
  const generated = serializeOpenApi(await createOpenApiDocument(fintrackVersion()));
  if (mode === 'write') {
    mkdirSync(path.dirname(outputFile), { recursive: true });
    writeFileSync(outputFile, generated);
    process.stdout.write(`Wrote ${relativeOutput}\n`);
    return 0;
  }
  const committed = existsSync(outputFile) ? readFileSync(outputFile, 'utf8') : null;
  const difference = diffOpenApi(committed, generated);
  if (difference === null) {
    process.stdout.write(`${relativeOutput} is up to date.\n`);
    return 0;
  }
  process.stderr.write(
    `${relativeOutput} is out of date (${difference}).\nRun \`pnpm api:openapi\` and commit the result.\n`,
  );
  return 1;
}

process.exitCode = await main(process.argv[2]);
