# Activity Weather Ranker

A service that takes a city or town and ranks the next 7 days for **skiing**, **surfing**, **outdoor sightseeing** and **indoor sightseeing**. Forecasts come from [Open-Meteo](https://open-meteo.com/), are stored in PostgreSQL and are refreshed on demand.

One NestJS app serves the same ranking use case three ways, and a Next.js app sits in front of it:

| Way in                                  | For                                              | Where                                             |
| --------------------------------------- | ------------------------------------------------ | ------------------------------------------------- |
| **GraphQL** (`/graphql`, public)        | the web app's rankings page, any API client      | [The API](#the-api)                               |
| **MCP** (`/mcp` with an API key, stdio) | AI hosts: Claude Code, Claude Desktop, Inspector | [docs/MCP.md](docs/MCP.md)                        |
| **Chat agent** (`POST /chat`, API key)  | the web app's chat page                          | [Web app and chat agent](#web-app-and-chat-agent) |

**Stack:** Node.js 24, TypeScript, NestJS 12 (`@nestjs/graphql` with Apollo Server 5, `@nestjs/mcp`, `@nestjs/ai`), PostgreSQL 17 with Drizzle ORM, Zod, Jest, pino; Next.js 16 and React 19 for the web app.

## Documentation

- **[docs/DECISIONS.md](docs/DECISIONS.md)**: why it is built this way, covering alternatives, trade-offs, open product questions and what was left out.
- **[docs/MCP.md](docs/MCP.md)**: the MCP server, how to connect Claude Code, Claude Desktop or MCP Inspector, and the Claude Code plugin.
- **[CLAUDE.md](CLAUDE.md)**: instructions for AI coding agents working in this repository; [docs/CLAUDE.template.md](docs/CLAUDE.template.md) is a reusable version for other TypeScript projects.

## Quick start

Requires Node.js 24 (see `.nvmrc`) and Docker, with port 5432 free.

```bash
cp .env.example .env     # local settings; only DATABASE_URL is required
docker compose up -d     # PostgreSQL 17 on localhost:5432
npm ci
npm run db:migrate       # applies the SQL migrations in drizzle/
npm run dev              # NestJS app on http://localhost:4000 (listens on 127.0.0.1 only)
```

GraphQL is at http://localhost:4000/graphql. MCP over HTTP and the chat need two API keys in `.env` (each at least 32 characters), and saving favorites over MCP needs a signing key:

```bash
echo "USER_API_KEY=$(openssl rand -hex 32)" >> .env
```

```bash
echo "ADMIN_API_KEY=$(openssl rand -hex 32)" >> .env
```

```bash
echo "REQUEST_STATE_KEY=$(openssl rand -hex 32)" >> .env
```

The web app runs alongside, on http://localhost:3000 (`web/.env.local` holds the API key the chat sends; see `web/.env.example`):

```bash
npm run dev:web
```

Opening http://localhost:4000/graphql in a browser shows GraphiQL (Nest's default IDE outside production), where you can run this query:

```graphql
{
  activityRankings(city: "Biarritz") {
    location {
      name
      country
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
```

The same query from a terminal:

```bash
curl -s http://localhost:4000/graphql -H 'content-type: application/json' --data '{"query":"{ activityRankings(city: \"Biarritz\") { location { name country timezone } fetchedAt stale activities { activity available unavailableReason days { date score rank reasons } } } }"}'
```

An abbreviated response (values follow the live forecast, so they differ from run to run):

```json
{
  "data": {
    "activityRankings": {
      "location": { "name": "Biarritz", "country": "France", "timezone": "Europe/Paris" },
      "fetchedAt": "2026-11-16T17:27:45.168Z",
      "stale": false,
      "activities": [
        {
          "activity": "SURFING",
          "available": true,
          "unavailableReason": null,
          "days": [
            {
              "date": "2026-11-16",
              "score": 66,
              "rank": 1,
              "reasons": ["swell period 8.3 s", "wave height 2.4 m", "wind 25.8 km/h"]
            }
          ]
        }
      ]
    }
  }
}
```

## Tests and checks

```bash
npm test                   # unit tests: no network, no database
npm run test:integration   # services and GraphQL against PostgreSQL (needs the Docker database)
npm run lint               # ESLint and Prettier
npm run typecheck          # tsc --noEmit
```

- Unit tests cover the scoring, ranking and availability rules, date handling, configuration, the Open-Meteo client, and the web app's GraphQL client and chat route.
- Integration tests also cover MCP (in memory, over real HTTP with keys and roles, and the confirmation flow against Postgres) and the chat agent, with FakeModel and no real LLM.
- Integration tests use a database named `ranker_test` on the same server: it is **dropped and recreated** at the start of every run, then migrated with the files in `drizzle/`.
- No test calls Open-Meteo. The client is tested against real responses recorded in `test/fixtures/openmeteo/`.
- A GitHub Actions workflow (`.github/workflows/ci.yml`) is set up to run all four commands on every push and pull request, with a PostgreSQL service container.

After changing `src/db/schema.ts`, `npm run db:generate` writes a new migration.

## Web app and chat agent

- **Rankings** (`/`, `/?city=Biarritz`): a Server Component calls `/graphql` on the server, so the browser never talks to the API. The best day of each activity, a seven-day chart per activity and the reasons behind every score.
- **Chat** (`/chat`): the page posts the conversation to its own route (`/api/chat`), which adds `CHAT_API_KEY` and forwards it to `POST /chat`. The key never reaches the browser, and the server keeps no conversation.
- **The agent** (`src/agent/`) runs inside the Nest app with `@nestjs/ai`. It may call only the two read-only tools (`get_activity_rankings`, `get_best_days`), as in-process method calls (the same methods MCP serves, never through MCP), with at most 5 steps, a 30-second timeout and a token budget (`AI_MAX_TOKENS`).
- **The model** is `AI_PROVIDER=fake` by default: a scripted FakeModel, no LLM. It reads a city from the message ("Biarritz", or "… in Biarritz"), calls the tool and summarizes the result, and every reply says it is simulated. `AI_PROVIDER=ollama` with `AI_MODEL` (e.g. `qwen3`) uses a local model through Ollama's OpenAI-compatible API.

## The API

There is one query, `activityRankings(city: String!)`; the schema is in [`src/graphql/schema.ts`](src/graphql/schema.ts). An operation may request one city: asking for a second one (`activityRankings` under another alias, including inside a fragment) is rejected before anything runs. Compare cities with separate requests.

- **`location`** is the place the search resolved to: Open-Meteo's top geocoding match. Adding a region disambiguates, e.g. `"Paris, Texas"`.
- **`activities`** always lists the four activities in the same order. When an activity is available, `days` holds seven local dates (today in the location's time zone, then the next six), each with a `score` from 0 to 100, a `rank` among the seven days (1 = best, equal scores share a rank) and `reasons` describing the measured conditions.
- **`available: false`** means the activity cannot be judged, not that the weather is bad. `unavailableReason` is `NO_MARINE_DATA` (no wave data, e.g. inland), `MARINE_TEMPORARILY_UNAVAILABLE` (the marine request failed and will be retried) or `INCOMPLETE_DATA` (an input is missing on at least one day). `days` is then empty.
- **`fetchedAt`** is when Open-Meteo was last asked for the oldest of the seven days served.
- **`stale`** is `true` only when this request tried to refresh expired weather data and the attempt failed, so previously stored weather was served. A refresh refused because the process is already running its maximum number of upstream operations counts as a failed attempt. `stale` is not a measure of age (use `fetchedAt`) and says nothing about marine data.

Errors have a code in `extensions.code`:

| Code                                          | When                                                                                                                           |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `BAD_USER_INPUT`                              | `city` is empty or longer than 100 characters                                                                                  |
| `LOCATION_NOT_FOUND`                          | the geocoder has no match                                                                                                      |
| `UPSTREAM_UNAVAILABLE`                        | Open-Meteo cannot be reached, or the upstream limit is reached, and nothing usable is stored                                   |
| `INTERNAL_SERVER_ERROR`                       | anything unexpected; generic message, details only in the logs                                                                 |
| `GRAPHQL_VALIDATION_FAILED`, `BAD_REQUEST`, … | invalid GraphQL (including more than one city per operation) or malformed HTTP requests, such as a body over 100 KB (HTTP 4xx) |

## How it works

```
GraphQL resolver ─► location service ─► forecast service ─► scoring and ranking (pure functions)
                         │                     │
                         └──── PostgreSQL ─────┤
                                               └──► Open-Meteo client (geocoding, forecast, marine)
```

- **Locations.** Search text is normalised (case, whitespace, Unicode) and looked up in Postgres. Only a search not seen before calls Open-Meteo's geocoder, and its result is stored, so the same text keeps resolving to the same place.
- **Caching and freshness.** Raw daily weather is stored per location and local date. A week is served from Postgres when all seven dates are stored and the weather is younger than the TTL (`FORECAST_TTL_SECONDS`, 1 hour by default). Otherwise the service fetches weather and marine forecasts for exactly those dates, writes them in a single upsert and returns what Postgres then holds. Concurrent requests for the same location and week within one process share a single refresh.
- **Failures.** If a refresh fails, a complete stored week is served with `stale: true`; an incomplete week is never served, and the request fails with `UPSTREAM_UNAVAILABLE`. If only the marine request fails, the weather is still stored and served, and surfing is `MARINE_TEMPORARILY_UNAVAILABLE` until a retry after `MARINE_RETRY_SECONDS` (5 minutes by default) succeeds.
- **Upstream limit.** Each process runs at most `UPSTREAM_MAX_CONCURRENT` upstream operations at once (10 by default). A geocode counts as one, and so does a refresh with its weather and marine calls together; requests that join a refresh already running take nothing extra. When the limit is reached the request does not wait: a refresh is skipped and handled like a failed one (a complete stored week is served, with `stale` as above, otherwise `UPSTREAM_UNAVAILABLE`), and a new search gets `UPSTREAM_UNAVAILABLE`. Nothing is written in either case.
- **Concurrent refreshes.** Each row records when its refresh was requested, and an upsert only replaces older rows, so a slow refresh that finishes last cannot overwrite data from a refresh requested after it. Across several instances this ordering relies on their clocks agreeing.
- **Scoring.** Scores are computed on read: `score = round(100 × gate × quality)`. Gates decide whether an activity is possible at all (enough snow, rideable waves, no downpour or gale); quality is a weighted mean of how pleasant the conditions are. Each input is a piecewise-linear curve, defined in one table per activity in [`src/domain/`](src/domain/). The seven days are then ranked within each activity.

## Assumptions

Several product questions are still open; each is listed with the assumption taken in [docs/DECISIONS.md](docs/DECISIONS.md#assumptions-and-open-product-questions). The ones that shape the results most: days are ranked within each activity, not across activities; days are local to the location and scored from daily aggregates; skiing and surfing are judged at the town's coordinates rather than at a ski resort or a particular beach; and all thresholds are judgment calls for a recreational user.

## Limitations

The main ones are below; the full list, with reasons, is in [docs/DECISIONS.md](docs/DECISIONS.md#known-limitations).

- Scoring thresholds and weights are unvalidated judgment calls.
- `fetchedAt` is when the service asked Open-Meteo, not the age of the underlying model run.
- The upstream limit bounds concurrent work in one process. It is not a rate limit and does not keep several instances within Open-Meteo's request quota.
- Timeouts bound each step — every Open-Meteo request, database connection attempt and SQL statement — but there is no overall deadline for a request.
- One out-of-range or non-numeric value rejects a whole Open-Meteo response; missing values (`null`) are accepted.
- A high-severity advisory in a transitive dependency (`@graphql-tools/utils`, via Apollo Server) cannot be fixed within the versions Apollo supports; its exploit preconditions are not met by this service ([analysis](docs/DECISIONS.md#runtime-exception-graphql-toolsutils)).
- Not production-ready: there is no deployment setup or metrics, GraphQL is open (see Security notes), and the servers listen on 127.0.0.1 only.
- MCP and the chat use two shared API keys from the environment, one per role, not user accounts: everyone with the user key is the same user, and favorites belong to a role. There is no per-client rate limit.
- Confirming a favorite over MCP HTTP needs a client on the 2026-07-28 protocol revision; over stdio both revisions work. A client could answer the confirmation itself; a confirmation that must come from a person needs a first-party UI.
- The default chat model is a script, not an LLM: it understands a city name, not free text.

## Security notes

- `city` is trimmed and limited to 1–100 characters.
- User input only ever becomes a query parameter of requests to the configured Open-Meteo base URLs; it never forms a host or path. Responses are validated before use.
- SQL is parameterised by Drizzle. Configuration comes from environment variables; `.env.example` contains local development values only.
- Error responses are designed not to reveal internals: unexpected errors return a generic message and are logged in full, and malformed HTTP requests get a JSON error instead of a stack trace. Tests cover these paths.
- Query depth is bounded because no schema type refers back to itself, and query breadth because an operation may request one city, so one request costs at most three Open-Meteo calls. Request bodies are limited to 100 KB. Apollo's CSRF protection is on and operation batching is off.
- Introspection and Apollo's landing page are enabled unless `NODE_ENV=production`.
- `/mcp` and `/chat` need `Authorization: Bearer <key>`: a missing or wrong key is a 401 before any MCP or agent code runs. Admin-only tools are refused to other roles on every call (403), whether or not they were listed. Keys are compared as SHA-256 digests in constant time and are never logged; the chat's key stays on the Next.js server.
- GraphQL is unauthenticated and not rate-limited, and each new city costs upstream requests and stored rows. Concurrent upstream work per process is capped (see How it works); a per-client rate limit belongs in front of the service, for example at a gateway.

## Configuration

| Variable                                                     | Default                     | Meaning                                                                                   |
| ------------------------------------------------------------ | --------------------------- | ----------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                               | — (required)                | PostgreSQL connection string                                                              |
| `PORT`                                                       | `4000`                      | HTTP port                                                                                 |
| `FORECAST_TTL_SECONDS`                                       | `3600`                      | How long stored weather is served before a refresh                                        |
| `MARINE_RETRY_SECONDS`                                       | `300`                       | How soon a failed marine request is retried                                               |
| `UPSTREAM_TIMEOUT_MS`                                        | `3000`                      | Timeout for each Open-Meteo request                                                       |
| `UPSTREAM_MAX_CONCURRENT`                                    | `10`                        | Upstream operations at once per process; beyond it, requests fall back without waiting    |
| `DB_CONNECTION_TIMEOUT_MS`                                   | `5000`                      | Timeout for opening a database connection                                                 |
| `DB_STATEMENT_TIMEOUT_MS`                                    | `5000`                      | PostgreSQL `statement_timeout` for every query                                            |
| `DB_POOL_MAX`                                                | `10`                        | Database connections per process; keep instances × this below `max_connections`           |
| `GEOCODING_BASE_URL`, `FORECAST_BASE_URL`, `MARINE_BASE_URL` | Open-Meteo's public API     | Upstream base URLs, e.g. to point tests or demos elsewhere                                |
| `USER_API_KEY`, `ADMIN_API_KEY`                              | — (unset)                   | Bearer keys for `/mcp` and `/chat`, at least 32 characters; without both, they answer 401 |
| `MCP_API_KEY`                                                | — (unset)                   | The stdio MCP server's key: the admin key makes it admin, otherwise it is a user          |
| `REQUEST_STATE_KEY`                                          | — (unset)                   | Signs MCP confirmation state; without it, saving favorites is refused                     |
| `AI_PROVIDER`, `AI_MODEL`                                    | `fake`, —                   | The chat agent's model: `fake` (no LLM) or `ollama` with a model name                     |
| `OLLAMA_BASE_URL`                                            | `http://127.0.0.1:11434/v1` | Ollama's OpenAI-compatible endpoint                                                       |
| `AI_MAX_TOKENS`                                              | `20000`                     | Token budget of one chat request                                                          |

The web app reads `API_URL` (default `http://127.0.0.1:4000`) and `CHAT_API_KEY` from `web/.env.local`.

## Project layout

```
src/
  config.ts             environment variables, validated with Zod
  domain/               scoring, availability, ranking and date logic (pure functions)
  openmeteo/client.ts   Open-Meteo requests and response validation
  db/                   Drizzle schema and connection pool
  services/             ranking use case, location lookup, forecast caching and refresh, upstream limiter,
                        favorites, cache statistics
  graphql/              schema, resolver, validation rules, error handling
  app.module.ts         NestJS modules: shared providers and GraphQLModule (Apollo)
  app.ts                the Nest app: CORS, JSON body limit, body-error handler
  mcp/                  MCP server: tools, resources, prompt, stdio entry point (docs/MCP.md)
  auth/                 API keys, roles, ApiKeyGuard and RolesGuard
  agent/                the chat agent (@nestjs/ai), its model and POST /chat
  deps.ts               builds the services from configuration (shared by both entry points)
  tokens.ts             DI tokens of the shared providers
  main.ts               wiring and startup
drizzle/                SQL migrations
web/                    Next.js app: rankings page, chat page and its server-side chat route
test/unit/              unit tests
test/integration/       PostgreSQL-backed tests with a fake Open-Meteo
plugins/weather-ranker/ Claude Code plugin: the MCP server configuration and a compare-cities skill
.claude-plugin/         marketplace listing the plugin (this repository is a plugin marketplace)
docs/DECISIONS.md       decision log
docs/MCP.md             MCP server and plugin setup
```

## Data

Weather data by [Open-Meteo.com](https://open-meteo.com/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Open-Meteo's free API is for non-commercial use and is rate-limited.

## AI assistance

This project was built with AI assistance. Claude Code helped plan the work and wrote most of the implementation, tests and documentation; a second AI assistant was used for background research. I defined the scope and constraints, evaluated the alternatives, asked for repeated reviews and corrections, and approved the technical decisions recorded in [docs/DECISIONS.md](docs/DECISIONS.md).
