import { Inject, Injectable, UseGuards } from '@nestjs/common';
import { Tool } from '@nestjs/mcp';
import { z } from 'zod';
import { Roles } from '../auth/roles';
import { RolesGuard } from '../auth/roles.guard';
import type { CacheStatsService } from '../services/cacheStats';
import { CACHE_STATS } from '../tokens';
import { nullableString } from './weather.tools';

/** Tools only the admin role may call; RolesGuard enforces it on every call. */
export const ADMIN_TOOLS: ReadonlySet<string> = new Set(['get_cache_stats']);

@Injectable()
@UseGuards(RolesGuard)
export class AdminTools {
  constructor(@Inject(CACHE_STATS) private readonly cacheStats: CacheStatsService) {}

  @Roles('admin')
  @Tool({
    name: 'get_cache_stats',
    title: 'Forecast cache statistics (admin)',
    description:
      'Admin only. How much the Postgres cache holds: stored locations, search lookups and ' +
      'forecast days, and when the oldest and newest stored forecasts were fetched.',
    outputSchema: z.object({
      locations: z.number().int(),
      lookups: z.number().int().describe('Normalised search texts mapped to a location.'),
      forecastDays: z.number().int().describe('Stored days of weather, all locations together.'),
      oldestFetchedAt: nullableString().describe('ISO-8601; null when the cache is empty.'),
      newestFetchedAt: nullableString().describe('ISO-8601; null when the cache is empty.'),
    }),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  })
  getCacheStats() {
    return this.cacheStats.getStats();
  }
}
