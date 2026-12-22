import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { type AppConfig, ConfigError, configWarnings, loadConfig } from './config/app-config.js';
import { assertSchemaUpToDate, SchemaMismatchError } from './database/migrate.js';
import { createLogger } from './logging/logger.js';

/** Validates the configuration first: an invalid one stops the process before anything starts. */
function readConfig(): AppConfig {
  try {
    return loadConfig(process.env);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    // The message lists the variables and rules only, never a value.
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
}

async function bootstrap(): Promise<void> {
  const config = readConfig();
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config), {
    logger: createLogger(config.logLevel),
  });
  configureApp(app);
  for (const warning of configWarnings(config)) new Logger('Config').warn(warning);
  // Migrations run before the API (compose.yaml: the migrate service); never serve an old or a newer schema.
  try {
    await assertSchemaUpToDate(app.get(DataSource));
  } catch (error) {
    if (!(error instanceof SchemaMismatchError)) throw error;
    new Logger('Bootstrap').fatal(error.message);
    await app.close();
    process.exit(1);
  }
  app.enableShutdownHooks();
  await app.listen(config.port);
}

await bootstrap();
