import { ConsoleLogger, type LogLevel as NestLogLevel } from '@nestjs/common';
import type { LogLevel } from '../config/app-config.js';
import { redactSensitive } from './redact.js';

/** The Nest levels written for each `LOG_LEVEL`; `info` is Nest's `log`. */
const NEST_LOG_LEVELS: Record<LogLevel, NestLogLevel[]> = {
  fatal: ['fatal'],
  error: ['fatal', 'error'],
  warn: ['fatal', 'error', 'warn'],
  info: ['fatal', 'error', 'warn', 'log'],
  debug: ['fatal', 'error', 'warn', 'log', 'debug'],
  verbose: ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'],
};

/**
 * Nest's console logger in JSON mode (one JSON object per line on stdout/stderr, ADR 0019), with
 * sensitive properties masked in every structured value before it is written.
 */
export class AppLogger extends ConsoleLogger {
  constructor(level: LogLevel) {
    super({ json: true, logLevels: NEST_LOG_LEVELS[level] });
  }

  override log(message: unknown, ...params: unknown[]): void {
    super.log(redactSensitive(message), ...params.map(redactSensitive));
  }

  override error(message: unknown, ...params: unknown[]): void {
    super.error(redactSensitive(message), ...params.map(redactSensitive));
  }

  override warn(message: unknown, ...params: unknown[]): void {
    super.warn(redactSensitive(message), ...params.map(redactSensitive));
  }

  override debug(message: unknown, ...params: unknown[]): void {
    super.debug(redactSensitive(message), ...params.map(redactSensitive));
  }

  override verbose(message: unknown, ...params: unknown[]): void {
    super.verbose(redactSensitive(message), ...params.map(redactSensitive));
  }

  override fatal(message: unknown, ...params: unknown[]): void {
    super.fatal(redactSensitive(message), ...params.map(redactSensitive));
  }
}

export function createLogger(level: LogLevel): AppLogger {
  return new AppLogger(level);
}
