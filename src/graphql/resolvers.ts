import type { RankingService } from '../services/rankingService';
import { toClientError } from './errors';

export interface ResolverDeps {
  rankingService: Pick<RankingService, 'getRankings'>;
}

/** A thin adapter: the use case lives in the ranking service; this maps it to the schema. */
export function createResolvers({ rankingService }: ResolverDeps) {
  return {
    Query: {
      async activityRankings(_parent: unknown, args: { city: string }) {
        try {
          const { location, fetchedAt, stale, activities } = await rankingService.getRankings(
            args.city,
          );
          return {
            location: { ...location, id: String(location.id) },
            fetchedAt: fetchedAt.toISOString(),
            stale,
            activities,
          };
        } catch (error) {
          throw toClientError(error);
        }
      },
    },
  };
}
