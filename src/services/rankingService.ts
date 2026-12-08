import { rankActivities } from '../domain/rank';
import type { ActivityRanking } from '../domain/types';
import { InvalidInputError } from './errors';
import type { ForecastService } from './forecastService';
import type { LocationService, StoredLocation } from './locationService';

const MAX_CITY_LENGTH = 100;

/** Trimmed; 1–100 characters (counted as Unicode code points, not UTF-16 units). */
export function validateCity(city: string): string {
  const trimmed = city.trim();
  if (trimmed.length === 0) throw new InvalidInputError('city must not be empty');
  if ([...trimmed].length > MAX_CITY_LENGTH) {
    throw new InvalidInputError(`city must be at most ${MAX_CITY_LENGTH} characters`);
  }
  return trimmed;
}

export interface CityRankings {
  location: StoredLocation;
  /** When the oldest of the seven days served was requested from Open-Meteo. */
  fetchedAt: Date;
  stale: boolean;
  activities: ActivityRanking[];
}

export interface RankingServiceDeps {
  locationService: Pick<LocationService, 'resolveLocation'>;
  forecastService: Pick<ForecastService, 'getWeek'>;
}

/**
 * The one "city → rankings" use case. Every transport (GraphQL now; MCP tools and agent
 * functions later) calls it, so validation and orchestration exist in one place.
 */
export function createRankingService({ locationService, forecastService }: RankingServiceDeps) {
  return {
    async getRankings(city: string): Promise<CityRankings> {
      const location = await locationService.resolveLocation(validateCity(city));
      const week = await forecastService.getWeek(location);
      return {
        location,
        fetchedAt: week.fetchedAt,
        stale: week.stale,
        activities: rankActivities(week.days),
      };
    },
  };
}

export type RankingService = ReturnType<typeof createRankingService>;
