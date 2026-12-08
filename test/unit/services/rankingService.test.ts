import { describe, expect, it } from '@jest/globals';
import { rankActivities } from '../../../src/domain/rank';
import { InvalidInputError } from '../../../src/services/errors';
import { createRankingService } from '../../../src/services/rankingService';
import { makeWeek } from '../domain/makeDay';

const LOCATION = {
  id: 1,
  name: 'Biarritz',
  country: 'France',
  admin1: null,
  latitude: 43.48,
  longitude: -1.56,
  timezone: 'Europe/Paris',
};
const WEEK = makeWeek([{}, {}, {}, {}, {}, {}, {}]);
const FETCHED_AT = new Date('2026-11-16T10:00:00Z');

function service() {
  const queries: string[] = [];
  const rankingService = createRankingService({
    locationService: {
      resolveLocation: (query: string) => {
        queries.push(query);
        return Promise.resolve(LOCATION);
      },
    },
    forecastService: {
      getWeek: () => Promise.resolve({ days: WEEK, fetchedAt: FETCHED_AT, stale: false }),
    },
  });
  return { rankingService, queries };
}

describe('rankingService.getRankings', () => {
  it('resolves the trimmed city, reads its week and ranks it', async () => {
    const { rankingService, queries } = service();

    const result = await rankingService.getRankings('  Biarritz ');

    expect(queries).toEqual(['Biarritz']);
    expect(result).toEqual({
      location: LOCATION,
      fetchedAt: FETCHED_AT,
      stale: false,
      activities: rankActivities(WEEK),
    });
  });

  it.each([
    ['   ', 'city must not be empty'],
    ['x'.repeat(101), 'city must be at most 100 characters'],
  ])('rejects an invalid city before calling any service (%#)', async (city, message) => {
    const { rankingService, queries } = service();

    const attempt = rankingService.getRankings(city);

    await expect(attempt).rejects.toThrow(InvalidInputError);
    await expect(attempt).rejects.toThrow(message);
    expect(queries).toEqual([]);
  });
});
