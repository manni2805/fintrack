// Runs the end-to-end tests (e2e/) against the production images behind a TLS proxy: builds the
// images, starts compose.yaml under a project name of its own, runs Playwright and removes
// everything it started, also after a failure or Ctrl+C. Needs Docker.
//
//   pnpm test:e2e                       everything
//   pnpm test:e2e --no-build            use the images of the last run
//   pnpm test:e2e --project phone-de    any other argument goes to Playwright
//
// Secrets are random per run, exist only in a temporary folder and are taken out of all output.

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createCertificate } from './e2e-certificate.mjs';
import { startProxy } from './e2e-proxy.mjs';

export const PROJECT = 'fintrack-e2e';
/** The frontend network of e2e/compose.e2e.yaml: requests from this machine come from there. */
const FRONTEND_SUBNET = '10.91.81.0/24';
const IMAGES = [
  { name: 'fintrack-api:e2e', dockerfile: 'apps/api/Dockerfile' },
  { name: 'fintrack-web:e2e', dockerfile: 'apps/web/Dockerfile' },
];
const REMOVE_BY_HAND = `docker compose --project-name ${PROJECT} down --volumes`;

/** What may stay in the results of a failed run: text, which is cleaned, and screenshots. */
const TEXT_FILES = new Set(['.md', '.txt', '.log']);
const IMAGE_FILES = new Set(['.png']);

/** Separates the options of this script from the arguments for Playwright. */
export function parseArguments(args) {
  return {
    build: !args.includes('--no-build'),
    // pnpm passes a `--` on.
    playwright: args.filter((arg) => arg !== '--no-build' && arg !== '--'),
  };
}

/**
 * Every variable compose.yaml reads. They are all set here, because Compose would otherwise take
 * them from the shell of the developer.
 */
export function composeVariables({ appUrl, dir }) {
  return {
    APP_URL: appUrl,
    PEPPER_ID: '1',
    REGISTRATION_MODE: 'invite',
    // The tests create their users through household invitations.
    HOUSEHOLD_INVITE_SIGNUP: 'true',
    AUTH_LOCAL_MFA: 'optional',
    LOG_LEVEL: 'info',
    SMTP_HOST: '',
    SMTP_PORT: '',
    SMTP_TLS_MODE: '',
    SMTP_USER: '',
    SMTP_FROM: '',
    VAPID_PUBLIC_KEY: '',
    VAPID_SUBJECT: '',
    TRUSTED_PROXIES: FRONTEND_SUBNET,
    WEB_BIND_ADDRESS: '127.0.0.1',
    WEB_PORT: '0', // Docker chooses a free one
    E2E_DIR: dir,
  };
}

/** Takes the secrets of the run and every session cookie, CSRF token and invitation out of a text. */
export function redact(text, secrets) {
  let clean = text;
  for (const secret of secrets) clean = clean.replaceAll(secret, '[removed]');
  return clean
    .replace(/(__Host-fintrack_session=)[^;\s"']+/g, '$1[removed]')
    .replace(/(x-csrf-token["']?\s*[:=]\s*["']?)[^\s"',]+/gi, '$1[removed]')
    .replace(/(\/invitation#)[^\s"')]+/g, '$1[removed]');
}

/** Cleans the text files below `dir` and deletes every file that cannot be cleaned (traces, …). */
export function cleanResults(dir, secrets) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    const extension = path.extname(entry.name).toLowerCase();
    if (TEXT_FILES.has(extension)) {
      writeFileSync(file, redact(readFileSync(file, 'utf8'), secrets));
    } else if (!IMAGE_FILES.has(extension)) {
      rmSync(file);
    }
  }
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const e2e = path.join(root, 'e2e');
const results = path.join(e2e, 'test-results');

/** Set by Ctrl+C or a termination: no further step starts, the clean-up runs. */
let stopped = false;
let running = null;

/**
 * Runs a program and resolves with its exit code and output. `onLine` receives the output line by
 * line instead of the terminal; `capture` only collects it.
 */
function run(command, args, { env = process.env, cwd = root, onLine, capture = false } = {}) {
  return new Promise((resolve, reject) => {
    const piped = capture || onLine !== undefined;
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ['ignore', piped ? 'pipe' : 'inherit', piped ? 'pipe' : 'inherit'],
    });
    running = child;
    const lines = [];
    const take = (line) => {
      lines.push(line);
      onLine?.(line);
    };
    if (piped) {
      createInterface({ input: child.stdout }).on('line', take);
      createInterface({ input: child.stderr }).on('line', take);
    }
    child.once('error', reject);
    child.once('close', (code) => {
      running = null;
      resolve({ code: code ?? 1, output: lines.join('\n') });
    });
  });
}

/** A step that must succeed. */
async function step(command, args, options) {
  if (stopped) throw new Error('Stopped');
  const { code, output } = await run(command, args, options);
  if (stopped) throw new Error('Stopped');
  if (code !== 0) {
    throw new Error(
      `${[command, ...args].join(' ')} failed (exit code ${code})${options?.capture ? `\n${output}` : ''}`,
    );
  }
  return output;
}

function writeSecrets(dir) {
  const secret = () => randomBytes(24).toString('base64url');
  const secrets = { db_password: secret(), pepper: secret(), user_password: secret() };
  for (const [name, value] of Object.entries(secrets)) writeFileSync(path.join(dir, name), value);
  writeFileSync(path.join(dir, 'smtp_password'), '');
  writeFileSync(path.join(dir, 'vapid_private_key'), '');
  // The users of the containers read these; the folder itself is closed to others (mkdtemp).
  for (const name of ['db_password', 'pepper', 'smtp_password', 'vapid_private_key']) {
    chmodSync(path.join(dir, name), 0o644);
  }
  // Given to Compose in place of a .env file of the developer.
  writeFileSync(path.join(dir, 'empty.env'), '');
  mkdirSync(path.join(dir, 'state'));
  return Object.values(secrets);
}

async function main() {
  const { build, playwright } = parseArguments(process.argv.slice(2));
  const started = Date.now();
  const report = (text) =>
    console.log(`[e2e ${((Date.now() - started) / 1000).toFixed(0)} s] ${text}`);

  const label = `label=com.docker.compose.project=${PROJECT}`;
  const found = await step('docker', ['ps', '--all', '--quiet', '--filter', label], {
    capture: true,
  });
  if (found.trim() !== '') {
    throw new Error(
      `Containers of the project ${PROJECT} exist: another run is active, or one was killed. ` +
        `If none is active, remove them with: ${REMOVE_BY_HAND}`,
    );
  }
  rmSync(results, { recursive: true, force: true });

  const dir = mkdtempSync(path.join(tmpdir(), 'fintrack-e2e-'));
  let proxy;
  let compose;
  let secrets = [];
  try {
    secrets = writeSecrets(dir);
    const certificate = createCertificate('localhost');
    const certificateFile = path.join(dir, 'certificate.pem');
    writeFileSync(certificateFile, certificate.cert);
    proxy = await startProxy(certificate);
    const appUrl = `https://localhost:${proxy.port}`;

    if (build) {
      // One after the other: both at once need more memory than a small laptop has.
      for (const { name, dockerfile } of IMAGES) {
        report(`Building ${name}`);
        await step('docker', ['build', '--quiet', '--file', dockerfile, '--tag', name, '.']);
      }
    }

    report('Installing the browser of this Playwright version, if it is missing');
    const cli = path.join(e2e, 'node_modules', '@playwright', 'test', 'cli.js');
    await step(process.execPath, [cli, 'install', '--only-shell', 'chromium'], { cwd: e2e });

    const composeEnv = { ...process.env, ...composeVariables({ appUrl, dir }) };
    compose = (args, options) =>
      run(
        'docker',
        [
          'compose',
          ...['--project-name', PROJECT, '--env-file', path.join(dir, 'empty.env')],
          ...['--file', 'compose.yaml', '--file', 'e2e/compose.e2e.yaml'],
          ...args,
        ],
        { env: composeEnv, ...options },
      );
    if (stopped) throw new Error('Stopped');
    report('Starting PostgreSQL, the API and the web server');
    const up = await compose(['up', '--detach', '--no-build', '--wait', '--wait-timeout', '180'], {
      capture: true,
    });
    if (stopped) throw new Error('Stopped');
    if (up.code !== 0) throw new Error(`The stack did not start:\n${redact(up.output, secrets)}`);
    const published = await compose(['port', 'web', '8080'], { capture: true });
    proxy.forwardTo(Number(published.output.trim().split(':').at(-1)));

    report(`Running Playwright against ${appUrl}`);
    const log = [];
    const tests = await run(process.execPath, [cli, 'test', ...playwright], {
      cwd: e2e,
      env: {
        ...process.env,
        E2E_BASE_URL: appUrl,
        E2E_DIR: dir,
        E2E_SPKI: certificate.spki,
        NODE_EXTRA_CA_CERTS: certificateFile,
      },
      onLine: (line) => {
        const clean = redact(line, secrets);
        log.push(clean);
        console.log(clean);
      },
    });
    if (tests.code !== 0) {
      mkdirSync(results, { recursive: true });
      writeFileSync(path.join(results, 'playwright.log'), log.join('\n'));
      const logs = await compose(['logs', '--no-color', '--timestamps'], { capture: true });
      writeFileSync(path.join(results, 'containers.log'), logs.output);
      report(`Failed; screenshots and logs are in ${results}`);
    }
    return tests.code;
  } finally {
    report('Removing everything this run started');
    cleanResults(results, secrets);
    await proxy?.close();
    if (compose) {
      const down = await compose(['down', '--volumes', '--remove-orphans', '--timeout', '5'], {
        capture: true,
      });
      if (down.code !== 0) {
        console.error(`${down.output}\nRemove the rest by hand: ${REMOVE_BY_HAND}`);
        process.exitCode = 1;
      }
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    report('Done');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      if (stopped) return; // the clean-up is running and must finish
      stopped = true;
      console.error('\nStopping …');
      running?.kill();
    });
  }
  try {
    const code = await main();
    process.exitCode ||= stopped ? 130 : code;
  } catch (error) {
    console.error(error.message);
    process.exitCode = stopped ? 130 : 1;
  }
}
