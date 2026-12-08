import pino from 'pino';
import { createApp } from './app';
import { loadConfig } from './config';
import { createDb } from './db/client';
import { createOpenMeteoClient } from './openmeteo/client';
import { createForecastService } from './services/forecastService';
import { createUpstreamLimiter } from './services/limiter';
import { createLocationService } from './services/locationService';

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

  const { db, pool } = createDb({
    databaseUrl: config.databaseUrl,
    connectionTimeoutMs: config.dbConnectionTimeoutMs,
    statementTimeoutMs: config.dbStatementTimeoutMs,
    poolMax: config.dbPoolMax,
  });
  const openMeteo = createOpenMeteoClient({
    ...config.openMeteo,
    timeoutMs: config.upstreamTimeoutMs,
  });

  // One limiter for both services, so the limit covers all upstream operations in this process.
  const upstreamLimiter = createUpstreamLimiter(config.upstreamMaxConcurrent);

  const app = await createApp({
    logger,
    locationService: createLocationService({
      db,
      geocode: (query) => openMeteo.geocode(query),
      limiter: upstreamLimiter,
      logger,
    }),
    forecastService: createForecastService({
      db,
      client: openMeteo,
      clock: () => new Date(),
      forecastTtlSeconds: config.forecastTtlSeconds,
      marineRetrySeconds: config.marineRetrySeconds,
      limiter: upstreamLimiter,
      logger,
    }),
  });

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
