import pino from 'pino';
import { createApp } from './app';
import { loadConfig } from './config';
import { createAppDeps } from './deps';

/** Local development server: listens on the loopback interface only. */
const HOST = '127.0.0.1';

async function main(): Promise<void> {
  try {
    process.loadEnvFile(); // a local .env, when there is one
  } catch {
    // No .env file: configuration comes from the environment.
  }
  const config = loadConfig();
  const logger = pino({ name: 'activity-weather-ranker' });

  const { deps, pool } = createAppDeps(config, logger);
  const app = await createApp(deps);

  await app.listen(config.port, HOST);
  logger.info({ url: `http://localhost:${config.port}/graphql` }, 'server.started');

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'server.stopping');
    // app.close() stops Apollo, which drains and closes the HTTP server.
    void app
      .close()
      .then(() => pool.end())
      .then(() => process.exit(0))
      .catch((error: unknown) => {
        logger.error({ err: error }, 'server.stop_failed');
        process.exit(1);
      });
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error: unknown) => {
  // Config errors never contain secret values (see loadConfig).
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
