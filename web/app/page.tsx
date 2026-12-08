import Link from 'next/link';
import { Suspense, type CSSProperties } from 'react';
import { fetchRankings, type ActivityRanking, type DayScore, type Rankings } from '../lib/graphql';
import {
  ACTIVITY_META,
  formatDay,
  PinIcon,
  ScoreRing,
  scoreStyle,
  SearchIcon,
  SparkIcon,
  UNAVAILABLE_TEXT,
} from './ui';

/** Server-only (no NEXT_PUBLIC_ prefix): the browser never talks to the API directly. */
const API_URL = process.env.API_URL ?? 'http://127.0.0.1:4000';

const EXAMPLES = ['Biarritz', 'Zakopane', 'Chamonix', 'Lisbon', 'Reykjavík'];

type SearchParams = Promise<{ city?: string | string[] }>;

/** The city lives in the URL (`/?city=Biarritz`), so results can be bookmarked and shared. */
export default async function HomePage({ searchParams }: { searchParams: SearchParams }) {
  const { city: raw } = await searchParams;
  const city = (Array.isArray(raw) ? raw[0] : raw) ?? '';

  return (
    <main className="page">
      <section className={`hero ${city ? 'compact' : ''}`}>
        {!city && (
          <p className="eyebrow">
            <SparkIcon /> 7-day forecast · 4 activities · one score each day
          </p>
        )}
        <h1>
          Find the <span className="gradient-text">perfect day</span> <br />
          for what you love
        </h1>
        {!city && (
          <p className="lede">
            Skiing, surfing or sightseeing: every day of the coming week scored from 0 to 100 from
            the real forecast, with the reasons behind each score.
          </p>
        )}
        <form method="get" className="searchbar" role="search">
          <SearchIcon />
          <input
            name="city"
            defaultValue={city}
            placeholder="Search a city — Biarritz, Zakopane, Paris, Texas…"
            aria-label="City"
            maxLength={100}
            autoComplete="off"
          />
          <button type="submit">Rank the week</button>
        </form>
        <div className="chips" aria-label="Examples">
          {EXAMPLES.map((example) => (
            <Link key={example} href={`/?city=${encodeURIComponent(example)}`} className="chip">
              {example}
            </Link>
          ))}
        </div>
      </section>

      {city !== '' && (
        // A new key per city restarts the boundary, so every search shows the loading state.
        <Suspense key={city} fallback={<ResultsSkeleton city={city} />}>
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
        <Notice title={`We couldn't find “${city}”`}>
          Try adding the country, for example “Paris, France” — or pick one of the cities above.
        </Notice>
      );
    case 'bad_input':
      return <Notice title="That search doesn't work">{result.message}</Notice>;
    case 'unavailable':
      return (
        <Notice title="The forecast is taking a break">
          Weather data is temporarily unavailable. Please try again in a minute.
        </Notice>
      );
    case 'ok':
      return <RankingsView rankings={result.rankings} />;
  }
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="glass notice">
      <h2>{title}</h2>
      <p>{children}</p>
    </section>
  );
}

/** The best day of an activity: lowest rank, then earliest date. */
const bestDay = (days: DayScore[]) =>
  [...days].sort((a, b) => a.rank - b.rank || a.date.localeCompare(b.date))[0]!;

function RankingsView({ rankings }: { rankings: Rankings }) {
  const { location } = rankings;
  const fetched = new Date(rankings.fetchedAt).toLocaleString('en-GB', {
    timeZone: location.timezone,
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <div className="results">
      <header className="place">
        <div>
          <p className="place-kicker">
            <PinIcon /> {[location.admin1, location.country].filter(Boolean).join(' · ')}
          </p>
          <h2>{location.name}</h2>
        </div>
        <div className="place-meta">
          <span className="pill">Forecast {fetched}</span>
          <span className="pill">{location.timezone}</span>
          {rankings.stale && (
            <span className="pill warn">Older data — the last refresh failed</span>
          )}
        </div>
      </header>

      <section aria-label="Best day for each activity" className="picks">
        {rankings.activities.map((ranking, i) => (
          <BestPick key={ranking.activity} ranking={ranking} index={i} />
        ))}
      </section>

      {rankings.activities.map((ranking, i) => (
        <WeekCard key={ranking.activity} ranking={ranking} index={i} />
      ))}
    </div>
  );
}

const accentStyle = (accent: string, index: number) =>
  ({ '--accent': accent, '--delay': `${index * 80}ms` }) as CSSProperties;

function BestPick({ ranking, index }: { ranking: ActivityRanking; index: number }) {
  const meta = ACTIVITY_META[ranking.activity];
  const best = ranking.available ? bestDay(ranking.days) : null;
  const day = best ? formatDay(best.date) : null;

  return (
    <article
      className={`glass pick ${best ? '' : 'muted'}`}
      style={accentStyle(meta.accent, index)}
    >
      <div className="pick-head">
        <span className="activity-icon">{meta.icon}</span>
        <span className="pick-label">{meta.label}</span>
      </div>
      {best && day ? (
        <div className="pick-body">
          <ScoreRing score={best.score} />
          {best.score > 0 ? (
            <div>
              <p className="pick-kicker">Best day</p>
              <p className="pick-day">
                {day.weekday} <span>{day.day}</span>
              </p>
            </div>
          ) : (
            <div>
              <p className="pick-kicker">This week</p>
              <p className="pick-day">No good day</p>
            </div>
          )}
        </div>
      ) : (
        <p className="pick-off">
          {ranking.unavailableReason
            ? UNAVAILABLE_TEXT[ranking.unavailableReason]
            : 'Not available'}
        </p>
      )}
    </article>
  );
}

function WeekCard({ ranking, index }: { ranking: ActivityRanking; index: number }) {
  const meta = ACTIVITY_META[ranking.activity];
  const best = ranking.available ? bestDay(ranking.days) : null;
  // Highlight a winner only when there is one: a week of zeros all shares rank 1.
  const winner = best && best.score > 0 ? best.date : null;

  return (
    <section className="glass week" style={accentStyle(meta.accent, index + 4)}>
      <header className="week-head">
        <span className="activity-icon">{meta.icon}</span>
        <div>
          <h3>{meta.label}</h3>
          <p>{meta.tagline}</p>
        </div>
      </header>

      {ranking.available ? (
        <>
          <ol className="bars">
            {ranking.days.map((day) => {
              const { weekday, day: date } = formatDay(day.date);
              return (
                <li
                  key={day.date}
                  className={day.date === winner ? 'best' : undefined}
                  style={scoreStyle(day.score)}
                  title={day.reasons.join('\n')}
                >
                  <span className="bar-score">{day.score}</span>
                  <span className="bar-track">
                    <span className="bar-fill" />
                  </span>
                  <span className="bar-day">{weekday}</span>
                  <span className="bar-date">{date}</span>
                  <span className="bar-rank">#{day.rank}</span>
                </li>
              );
            })}
          </ol>
          <details className="why">
            <summary>Why these scores?</summary>
            <ul>
              {ranking.days.map((day) => {
                const { weekday, day: date } = formatDay(day.date);
                return (
                  <li key={day.date}>
                    <b>
                      {weekday} {date}
                    </b>{' '}
                    <span className="score-tag" style={scoreStyle(day.score)}>
                      {day.score}
                    </span>
                    <span className="reasons">{day.reasons.join(' · ')}</span>
                  </li>
                );
              })}
            </ul>
          </details>
        </>
      ) : (
        <p className="week-off">
          {ranking.unavailableReason
            ? UNAVAILABLE_TEXT[ranking.unavailableReason]
            : 'Not available.'}
        </p>
      )}
    </section>
  );
}

/** What the page shows while the forecast loads: the shape of the results, shimmering. */
function ResultsSkeleton({ city }: { city: string }) {
  return (
    <div className="results" aria-busy="true" aria-label={`Loading the forecast for ${city}`}>
      <div className="skeleton title" />
      <div className="picks">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton pick-skeleton" />
        ))}
      </div>
      {[0, 1].map((i) => (
        <div key={i} className="skeleton week-skeleton" />
      ))}
    </div>
  );
}
