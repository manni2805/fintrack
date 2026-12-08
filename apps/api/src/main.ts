import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { type AppConfig, ConfigError, loadConfig } from './config/app-config.js';
import { assertSchemaUpToDate } from './database/migrate.js';
import { DataSource } from 'typeorm';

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
  const app = configureApp(await NestFactory.create(AppModule.register(config)));
  // Migrations run before the API (compose.yaml: the migrate service); never serve an old schema.
  await assertSchemaUpToDate(app.get(DataSource));
  app.enableShutdownHooks();
  await app.listen(config.port);
}

await bootstrap();
