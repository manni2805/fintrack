import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { type AppConfig, configWarnings } from './config/app-config.js';
import { assertSchemaUpToDate, SchemaMismatchError } from './database/migrate.js';
import { createLogger } from './logging/logger.js';

/**
 * The API, ready to listen, or `null` after logging why it must not start: the database is older or
 * newer than this version (ADR 0022). The check comes before `listen()`, which starts the timers and
 * jobs (`onApplicationBootstrap`), so a refused start writes nothing.
 *
 * Nest's messages wait in its buffer until the check has passed. Docker restarts a refused API again
 * and again, and each attempt logs only the reason. Nest prints the buffer itself if it cannot
 * create the application, e.g. because the database does not answer.
 */
export async function createApp(config: AppConfig): Promise<NestExpressApplication | null> {
  const logger = createLogger(config.logLevel);
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config), {
    logger,
    bufferLogs: true,
  });
  configureApp(app);
  for (const warning of configWarnings(config)) new Logger('Config').warn(warning);
  try {
    await assertSchemaUpToDate(app.get(DataSource));
  } catch (error) {
    if (!(error instanceof SchemaMismatchError)) {
      app.flushLogs();
      throw error;
    }
    await app.close();
    // Past the buffer, which is dropped with the process.
    logger.fatal(error.message, 'Bootstrap');
    return null;
  }
  app.flushLogs();
  return app;
}
