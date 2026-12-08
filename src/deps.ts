import type { AppDeps } from './app.module';
import { roleForKey } from './auth/roles';
import type { Config } from './config';
import { createDb } from './db/client';
import { createOpenMeteoClient } from './openmeteo/client';
import { createCacheStats } from './services/cacheStats';
import { createFavoritesService } from './services/favoritesService';
import { createForecastService } from './services/forecastService';
import { createUpstreamLimiter } from './services/limiter';
import { createLocationService } from './services/locationService';
import type { Logger } from './services/logger';

/**
 * Builds the services from configuration: the one composition root shared by the HTTP server
 * (`main.ts`) and the MCP stdio server (`mcp/stdio.ts`). The caller ends the pool on shutdown.
 */
export function createAppDeps(config: Config, logger: Logger) {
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

  const keys = { userApiKey: config.userApiKey, adminApiKey: config.adminApiKey };
  const deps: AppDeps = {
    logger,
    cacheStats: createCacheStats(db),
    favorites: createFavoritesService(db),
    requestStateKey: config.requestStateKey,
    ai: config.ai,
    auth: {
      ...keys,
      // The process that a host starts over stdio is trusted; its key only picks the role.
      stdioRole: roleForKey(config.mcpApiKey, { ...keys, stdioRole: 'user' }) ?? 'user',
    },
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
  };
  return { deps, pool };
}
