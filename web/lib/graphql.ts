/** Server-side client for the one GraphQL query the page needs. Never runs in the browser. */

export const RANKINGS_QUERY = /* GraphQL */ `
  query Rankings($city: String!) {
    activityRankings(city: $city) {
      location {
        name
        country
        admin1
        timezone
      }
      fetchedAt
      stale
      activities {
        activity
        available
        unavailableReason
        days {
          date
          score
          rank
          reasons
        }
      }
    }
  }
`;

export type Activity = 'SKIING' | 'SURFING' | 'OUTDOOR_SIGHTSEEING' | 'INDOOR_SIGHTSEEING';
export type UnavailableReason =
  'NO_MARINE_DATA' | 'MARINE_TEMPORARILY_UNAVAILABLE' | 'INCOMPLETE_DATA';

export interface DayScore {
  date: string;
  score: number;
  rank: number;
  reasons: string[];
}

export interface ActivityRanking {
  activity: Activity;
  available: boolean;
  unavailableReason: UnavailableReason | null;
  days: DayScore[];
}

export interface Rankings {
  location: { name: string; country: string | null; admin1: string | null; timezone: string };
  fetchedAt: string;
  stale: boolean;
  activities: ActivityRanking[];
}

/** The outcomes the page shows as normal states. Anything else is thrown (error boundary). */
export type RankingsResult =
  | { kind: 'ok'; rankings: Rankings }
  | { kind: 'not_found' | 'bad_input' | 'unavailable'; message: string };

/** API error codes whose message is written for users, and the state each one maps to. */
const EXPECTED_ERRORS = {
  LOCATION_NOT_FOUND: 'not_found',
  BAD_USER_INPUT: 'bad_input',
  UPSTREAM_UNAVAILABLE: 'unavailable',
} as const;

interface GraphQLResponse {
  data?: { activityRankings?: Rankings | null } | null;
  errors?: { message: string; extensions?: { code?: string } }[];
}

export async function fetchRankings(
  city: string,
  options: { apiUrl: string; fetch?: typeof fetch },
): Promise<RankingsResult> {
  const fetchFn = options.fetch ?? fetch;
  const response = await fetchFn(new URL('/graphql', options.apiUrl), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: RANKINGS_QUERY, variables: { city } }),
    // The API caches forecasts itself; Next.js must not serve an old answer.
    cache: 'no-store',
  });

  let body: GraphQLResponse;
  try {
    body = (await response.json()) as GraphQLResponse;
  } catch {
    throw new Error(`The API answered HTTP ${response.status} without a JSON body`);
  }

  const [error] = body.errors ?? [];
  if (error) {
    const code = error.extensions?.code;
    const kind =
      code && code in EXPECTED_ERRORS
        ? EXPECTED_ERRORS[code as keyof typeof EXPECTED_ERRORS]
        : null;
    if (kind) return { kind, message: error.message };
    // Unexpected (e.g. INTERNAL_SERVER_ERROR): not a user-facing state, so the error page shows it.
    throw new Error(`The API returned an error (${code ?? 'no code'})`);
  }

  const rankings = body.data?.activityRankings;
  if (!rankings) throw new Error('The API returned no rankings');
  return { kind: 'ok', rankings };
}
