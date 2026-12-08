import { sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { dailyForecasts, locationLookups, locations } from '../db/schema';

export interface CacheStats {
  locations: number;
  lookups: number;
  forecastDays: number;
  /** ISO-8601, or null when nothing is stored. */
  oldestFetchedAt: string | null;
  newestFetchedAt: string | null;
}

/** A fixed, read-only summary of what the Postgres cache holds. */
export function createCacheStats(db: Db) {
  return {
    async getStats(): Promise<CacheStats> {
      const { rows } = await db.execute<{
        locations: number;
        lookups: number;
        forecast_days: number;
        oldest: Date | null;
        newest: Date | null;
      }>(sql`
        select
          (select count(*)::int from ${locations}) as locations,
          (select count(*)::int from ${locationLookups}) as lookups,
          (select count(*)::int from ${dailyForecasts}) as forecast_days,
          (select min(${dailyForecasts.fetchedAt}) from ${dailyForecasts}) as oldest,
          (select max(${dailyForecasts.fetchedAt}) from ${dailyForecasts}) as newest
      `);
      const row = rows[0]!;
      const iso = (value: Date | string | null) =>
        value === null ? null : new Date(value).toISOString();
      return {
        locations: row.locations,
        lookups: row.lookups,
        forecastDays: row.forecast_days,
        oldestFetchedAt: iso(row.oldest),
        newestFetchedAt: iso(row.newest),
      };
    },
  };
}

export type CacheStatsService = ReturnType<typeof createCacheStats>;
