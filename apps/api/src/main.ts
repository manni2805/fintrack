import 'reflect-metadata';
import { type AppConfig, ConfigError, loadConfig } from './config/app-config.js';
import { createApp } from './create-app.js';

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
  const app = await createApp(config);
  if (app === null) process.exit(1);
  app.enableShutdownHooks();
  await app.listen(config.port);
}

await bootstrap();
