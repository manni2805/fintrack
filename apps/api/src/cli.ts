// Admin commands of the API image: node dist/cli.js <command> (see cli/run-cli.ts).
// Self-hosters run it in the api container: docker compose exec api node dist/cli.js help
import 'reflect-metadata';
import { runCli } from './cli/run-cli.js';
import { systemClock } from './common/clock.js';
import { loadCliConfig } from './config/app-config.js';

process.exitCode = await runCli(
  process.argv.slice(2),
  () => ({ ...loadCliConfig(process.env), clock: systemClock }),
  {
    out: (text) => process.stdout.write(`${text}\n`),
    err: (text) => process.stderr.write(`${text}\n`),
  },
);
