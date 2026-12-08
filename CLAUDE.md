# activity-weather-ranker

Ranks the next 7 days for skiing, surfing, outdoor and indoor sightseeing in a city, from Open-Meteo weather persisted in PostgreSQL. One NestJS app serves GraphQL (`/graphql`), MCP (`/mcp`, plus a stdio entry point) and a chat agent (`POST /chat`); `web/` is a Next.js client.

Read on demand, don't duplicate here: `README.md` (run, config table, security notes), `docs/DECISIONS.md` (why things are built this way), `docs/MCP.md` (MCP access, hosts, Inspector).

## Commands

Use Node 24 (`.nvmrc`); Jest 30 fails on older versions. Check `node -v` before running anything.

- `npm test`: unit tests, no network or database.
- `npm run test:integration`: needs `docker compose up -d`; drops and recreates the `ranker_test` database.
- `npm run lint`, `npm run typecheck` (both also cover `web/`).
- `npm run dev` (API, port 4000), `npm run dev:web` (port 3000).
- `npm run build`: refreshes `dist/`, which the stdio MCP server (`npm run mcp:stdio`) and Claude Code's `weather` server run from. Rebuild after changing `src/`, then reconnect `weather` with `/mcp`.
- `npm run db:generate` after editing `src/db/schema.ts`. `npm run db:migrate` changes the database schema and needs approval (below).

Test in proportion to the change. For a backend change, run the tests that cover it, plus `npm run typecheck`. For a `web/` change, run `npm test` (it includes the `web/` tests) and `npm run typecheck`, and check the affected page in the browser. Before finishing a significant stage, run the full set: lint, typecheck, unit and integration. Docs-only changes need only `npx prettier --check <file>`. Always report the real output of whatever was run.

## Architecture rules

- `src/domain/` is pure: no I/O, no clock, no Nest. Scoring curves and weights live in the activity tables there.
- `services/rankingService.ts` is the one "city → rankings" use case. GraphQL resolvers, MCP tools (`@Tool`) and agent functions (`@AgentFunction`) are thin adapters over it. Never copy orchestration or scoring into an adapter, prompt or resource.
- Services are plain objects built by factories in `src/deps.ts`, injected by the symbols in `src/tokens.ts` with `@Inject(TOKEN)`. There is no decorator metadata, so type-based injection does not work.
- Responses are always re-read from Postgres, never built from an upstream payload. Keep the freshness, single-flight and guarded-upsert rules in `forecastService.ts` intact. Change them only with a test that proves the new behaviour.
- Validate untrusted input with Zod at the boundary (env, Open-Meteo, GraphQL args, MCP and agent schemas). Client-facing errors use the fixed codes and wording in `graphql/errors.ts` and `mcp/errors.ts`. Never leak internals.
- In the stdio MCP server, stdout carries only protocol messages; logs go to stderr.
- HTTP servers listen on 127.0.0.1 only.
- Tests never call Open-Meteo or a real LLM. Use recorded fixtures, fakes and FakeModel.

## Conventions

- Strict TypeScript, CommonJS, Prettier formatting. Code, comments, docs and commit messages are in English.
- Prefer small changes in existing files over new abstractions or layers.
- Record a real design decision in `docs/DECISIONS.md` as part of the same change.

## Security and privacy

- The app and tests may load `.env` and `web/.env.local`. Their contents must never enter the agent's context, output or logs. Don't open, print or `cat` them, or other secrets (API keys, tokens, `~/.ssh`), unless the user approves it for a specific need. To check whether a setting exists, look at its name only (e.g. `grep -c '^USER_API_KEY=' .env`). Document new settings in `.env.example` with safe local values only.
- A Claude subscription OAuth token is never an API credential for this app.
- Authorization lives in guards (`src/auth/`), checked on every call. Tool descriptions, annotations, prompts and tool-list filtering are not security boundaries.

## What needs human approval

Do these without asking: read code, run the commands above except `db:migrate`, edit files within the task or stage the user approved.

Ask first, and wait for an explicit yes, before:

- adding, removing or upgrading a dependency;
- running `npm run db:migrate`, unless the approved task covers it and it targets a disposable local or test database;
- changing the GraphQL schema, an MCP tool name or schema, a DB schema or migration, or scoring curves and weights;
- deleting files, or work beyond the approved task or stage;
- calling external services other than Open-Meteo through the app;
- any git write: staging (`git add`), commit, branch, merge, rebase, amend, tag, push.

For multi-stage work: do one stage, stop, report what changed and the real test output, and wait for approval before the next stage.

## Commits and pushes

- Commit only when the user asks, and on the branch they name. Never push, merge or open a PR unless explicitly told to, each time. Never force-push or rewrite pushed history.
- Stage files by explicit path, never `git add -A`, `git add .` or `git commit -a`. Before committing, show `git diff --cached --name-status` and check the staged diff for secrets and unrelated files.
- Keep the repo-local git identity as configured. No `Co-Authored-By` or tool attribution lines.
- Do not commit `web/AGENTS.md`: `next dev` regenerates it.
