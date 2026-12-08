import Link from 'next/link';
import { Suspense } from 'react';
import {
  fetchRankings,
  type Activity,
  type ActivityRanking,
  type Rankings,
  type UnavailableReason,
} from '../lib/graphql';

/** Server-only (no NEXT_PUBLIC_ prefix): the browser never talks to the API directly. */
const API_URL = process.env.API_URL ?? 'http://127.0.0.1:4000';

const ACTIVITY_LABELS: Record<Activity, string> = {
  SKIING: 'Skiing',
  SURFING: 'Surfing',
  OUTDOOR_SIGHTSEEING: 'Outdoor sightseeing',
  INDOOR_SIGHTSEEING: 'Indoor sightseeing',
};

const UNAVAILABLE_TEXT: Record<UnavailableReason, string> = {
  NO_MARINE_DATA: 'No wave data for this place (it is probably inland).',
  MARINE_TEMPORARILY_UNAVAILABLE: 'Wave data is temporarily unavailable. It is retried shortly.',
  INCOMPLETE_DATA: 'Some weather data this activity needs is missing.',
};

type SearchParams = Promise<{ city?: string | string[] }>;

/** The city lives in the URL (`/?city=Biarritz`), so results can be bookmarked and shared. */
export default async function HomePage({ searchParams }: { searchParams: SearchParams }) {
  const { city: raw } = await searchParams;
  const city = (Array.isArray(raw) ? raw[0] : raw) ?? '';

  return (
    <main>
      <h1>Activity Weather Ranker</h1>
      <p className="note">
        Rankings · <Link href="/chat">Chat</Link>
      </p>
      <form method="get" className="search">
        <input
          name="city"
          defaultValue={city}
          placeholder="City, e.g. Biarritz or Paris, Texas"
          aria-label="City"
          maxLength={100}
        />
        <button type="submit">Rank the week</button>
      </form>

      {city === '' ? (
        <p className="note">Enter a city to rank the next 7 days for four activities.</p>
      ) : (
        // A new key per city restarts the boundary, so every search shows the loading state.
        <Suspense key={city} fallback={<p className="note">Loading the forecast for {city}…</p>}>
          <Results city={city} />
        </Suspense>
      )}
    </main>
  );
}

/** An async Server Component: it runs on the server and streams in when the API answers. */
async function Results({ city }: { city: string }) {
  const result = await fetchRankings(city, { apiUrl: API_URL });

  switch (result.kind) {
    case 'not_found':
      return (
        <p className="problem">
          No place found for “{city}”. Try adding the country, e.g. “Paris, France”.
        </p>
      );
    case 'bad_input':
      return <p className="problem">{result.message}</p>;
    case 'unavailable':
      return (
        <p className="problem">Weather data is temporarily unavailable. Please try again soon.</p>
      );
    case 'ok':
      return <RankingsView rankings={result.rankings} />;
  }
}

function RankingsView({ rankings }: { rankings: Rankings }) {
  const { location } = rankings;
  const place = [location.name, location.admin1, location.country].filter(Boolean).join(', ');
  const fetched = new Date(rankings.fetchedAt).toLocaleString('en-GB', {
    timeZone: location.timezone,
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <section>
      <h2>{place}</h2>
      <p className="note">
        Forecast fetched {fetched} ({location.timezone}).
        {rankings.stale && (
          <strong className="stale"> Showing older stored data: the latest refresh failed.</strong>
        )}
      </p>
      {rankings.activities.map((ranking) => (
        <ActivityCard key={ranking.activity} ranking={ranking} />
      ))}
    </section>
  );
}

function ActivityCard({ ranking }: { ranking: ActivityRanking }) {
  return (
    <article className="card">
      <h3>{ACTIVITY_LABELS[ranking.activity]}</h3>
      {ranking.available ? (
        <table>
          <thead>
            <tr>
              <th>Day</th>
              <th>Score</th>
              <th>Rank</th>
              <th>Why</th>
            </tr>
          </thead>
          <tbody>
            {ranking.days.map((day) => (
              // Highlight the best day, unless every day scores 0 (all share rank 1).
              <tr key={day.date} className={day.rank === 1 && day.score > 0 ? 'best' : undefined}>
                <td>{formatDay(day.date)}</td>
                <td className="score">{day.score}</td>
                <td>#{day.rank}</td>
                <td className="reasons">{day.reasons.join('; ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="problem">
          Not available.{' '}
          {ranking.unavailableReason ? UNAVAILABLE_TEXT[ranking.unavailableReason] : null}
        </p>
      )}
    </article>
  );
}

/** "2026-12-12" → "Sat 12 Dec". The date is already local to the place, so format it in UTC. */
function formatDay(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}
