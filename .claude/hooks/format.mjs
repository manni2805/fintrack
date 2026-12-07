// PostToolUse hook: format a file with Prettier after Claude Code edited or wrote it.
//
// Input: the hook event as JSON on stdin (`tool_input.file_path` is absolute).
// Behaviour:
// - Only files inside the project directory are formatted.
// - Before Prettier is installed (early setup), the hook exits silently.
// - Files Prettier does not know are skipped (`--ignore-unknown`); `.prettierignore` applies.
// - A Prettier error is reported to Claude (exit code 2) but never blocks: the edit already happened.
// Cross-platform on purpose: no shell, no jq, no bash.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const readStdin = async () => {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
};

const projectDir = path.resolve(process.env.CLAUDE_PROJECT_DIR ?? process.cwd());

let event;
try {
  event = JSON.parse((await readStdin()) || '{}');
} catch {
  process.exit(0);
}

const filePath = event?.tool_input?.file_path;
if (typeof filePath !== 'string' || filePath.length === 0) process.exit(0);

const absolute = path.resolve(projectDir, filePath);
const relative = path.relative(projectDir, absolute);
if (relative.startsWith('..') || path.isAbsolute(relative) || !existsSync(absolute))
  process.exit(0);

const prettierBin = path.join(projectDir, 'node_modules', 'prettier', 'bin', 'prettier.cjs');
if (!existsSync(prettierBin)) process.exit(0);

const result = spawnSync(
  process.execPath,
  [prettierBin, '--write', '--ignore-unknown', '--log-level', 'warn', absolute],
  {
    cwd: projectDir,
    encoding: 'utf8',
  },
);

if (result.status !== 0) {
  process.stderr.write(`Prettier could not format ${relative}:\n${result.stderr || result.stdout}`);
  process.exit(2);
}
