# MCP server

The same NestJS app serves the API to AI hosts over the [Model Context Protocol](https://modelcontextprotocol.io) (`@nestjs/mcp`, spec revision 2026-07-28, 2025 clients served too), two ways:

- **Streamable HTTP** at `http://localhost:4000/mcp`, next to `/graphql`. Stateless: each request is served on its own, so there is no session to share between instances. It needs an API key.
- **stdio**: the host starts `dist/src/mcp/stdio.js` as a child process and talks JSON-RPC over stdin/stdout. Logs go to stderr.

## Access

| Role    | Over HTTP                              | Over stdio                                    | Can call                             |
| ------- | -------------------------------------- | --------------------------------------------- | ------------------------------------ |
| `user`  | `Authorization: Bearer $USER_API_KEY`  | the default                                   | the weather tools, resources, prompt |
| `admin` | `Authorization: Bearer $ADMIN_API_KEY` | `MCP_API_KEY` set to the admin key in its env | also `get_cache_stats`               |

- No key, a wrong key or no `Bearer` scheme: **401** with `WWW-Authenticate: Bearer`, before any MCP code runs (`ApiKeyGuard` on the `/mcp` route). Without both keys configured, every request is 401.
- A user is not shown `get_cache_stats`, and `RolesGuard` refuses it on every call anyway (403): hiding is convenience, the guard is the enforcement. Tool descriptions and annotations are not security.
- Only `localhost` and `127.0.0.1` in the `Host` header, and only local pages as a browser `Origin` (403 otherwise). The server listens on 127.0.0.1.
- Every call is logged once (`mcp.call`: primitive, role, transport, duration, outcome), without arguments or keys.

Generate the keys into `.env` (each at least 32 characters):

```bash
echo "USER_API_KEY=$(openssl rand -hex 32)" >> .env
```

```bash
echo "ADMIN_API_KEY=$(openssl rand -hex 32)" >> .env
```

## Tools

| Tool                    | Arguments                       | Returns                                                              |
| ----------------------- | ------------------------------- | -------------------------------------------------------------------- |
| `get_activity_rankings` | `city`                          | The same rankings as the GraphQL query: 4 activities × 7 days.       |
| `get_best_days`         | `city`, `activity`, `limit` 1–7 | The best days of one activity, best first, or why it is unavailable. |

Both call the shared `rankingService.getRankings` use case, are read-only, and validate their arguments strictly (unknown keys are rejected). Errors use the same wording as GraphQL.

## Saving a favorite city (confirmation)

`save_favorite_city({ city })` writes only after the user confirms, through MCP elicitation:

1. First call: the city is resolved and the tool answers "input required" with a yes/no question (`Save Biarritz, New Aquitaine, France as a favorite city?`) and a signed `requestState` (HMAC with `REQUEST_STATE_KEY`, valid 2 minutes) that holds the role, the city and the resolved location. Nothing is written.
2. The client asks the user and calls again with the answer and the state. Accept saves the location from the signed state (no second geocoding); decline or cancel saves nothing. Saving a city twice changes nothing (`alreadySaved: true`).

The model cannot skip the question: the tool's arguments are strict, so `confirmed: true` is rejected, and the answer only comes from the client's elicitation response. A client could still fake that answer; a confirmation that must come from a person needs a first-party UI. Over HTTP this needs a client on the 2026-07-28 revision; over stdio both revisions work. `list_favorite_cities` reads them back. Favorites belong to a role (`user` or `admin`), since this demo has API keys, not user accounts.

## Resources and prompts

| Primitive         | Name                           | What it gives                                                                                                       |
| ----------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Resource          | `weather://activities`         | The activities, what a score and a rank mean, and the unavailable reasons (from the GraphQL schema's descriptions). |
| Resource template | `weather://scoring/{activity}` | One activity's inputs, gates and weighted factors with their curves, read from the domain models.                   |
| Prompt            | `weekend-plan` (`city`)        | Instructions to plan the coming Saturday and Sunday, with those dates worked out in the city's time zone.           |

Tools are called by the model, resources are context the host or user attaches, and prompts are templates the user picks (in Claude Code: `/mcp__weather__weekend-plan Biarritz`). An unknown activity in the template URI is the protocol's resource-not-found error.

## Build and run

The database must be running (`docker compose up -d`, `npm run db:migrate`). Hosts run the compiled server:

```bash
npm run build
```

## Claude Code

Replace the path with the absolute path of this repository:

```bash
claude mcp add --transport stdio weather --env DATABASE_URL=postgres://ranker:ranker@localhost:5432/ranker -- node /ABSOLUTE/PATH/activity-weather-ranker/dist/src/mcp/stdio.js
```

Then `/mcp` in Claude Code shows `weather` as connected; ask, for example, "What is the best day to surf in Biarritz this week?". The host must run Node 24.

Or over HTTP, with `npm run dev` running (the key is stored in Claude Code's local config):

```bash
claude mcp add --transport http weather-http http://localhost:4000/mcp --header "Authorization: Bearer $USER_API_KEY"
```

## Claude Desktop

Add to `~/Library/Application Support/Claude/claude_desktop_config.json` and restart Claude Desktop:

```json
{
  "mcpServers": {
    "weather": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/activity-weather-ranker/dist/src/mcp/stdio.js"],
      "env": { "DATABASE_URL": "postgres://ranker:ranker@localhost:5432/ranker" }
    }
  }
}
```

The server's stderr is in `~/Library/Logs/Claude/mcp*.log`. If Desktop's `node` is older than 24, give `command` the absolute path of a Node 24 binary.

## MCP Inspector (no LLM)

Inspector 2.18 needs Node ≥ 24.22.1; on Node 24.21 use `@2.13.0`. The mode flag comes first, and the target before the other flags.

```bash
DATABASE_URL=postgres://ranker:ranker@localhost:5432/ranker npx @modelcontextprotocol/inspector@2.13.0 --cli node dist/src/mcp/stdio.js --method tools/list
```

```bash
DATABASE_URL=postgres://ranker:ranker@localhost:5432/ranker npx @modelcontextprotocol/inspector@2.13.0 --cli node dist/src/mcp/stdio.js --method tools/call --tool-name get_best_days --tool-arg city=Biarritz --tool-arg activity=SURFING
```

Over HTTP, with `npm run dev` running and the keys from `.env` in the shell (`set -a; . ./.env; set +a`):

```bash
npx @modelcontextprotocol/inspector@2.13.0 --cli http://localhost:4000/mcp --transport http --method tools/list --header "Authorization: Bearer $ADMIN_API_KEY"
```

Without `--cli`, the same command opens the web UI. Wrong data in the Inspector is a server bug; correct data there but a wrong tool choice in a host is a model/description issue.

## Claude Code plugin

`plugins/weather-ranker/` packages this server for Claude Code, together with a `compare-cities` skill that compares 2–5 cities for one activity using `get_best_days`. The repository root is a plugin marketplace (`.claude-plugin/marketplace.json`). The plugin asks for two values at install time: the path of a built checkout and the path of a Node 24 binary.

```bash
claude plugin marketplace add volkovillya/activity-weather-ranker
```

```bash
claude plugin install weather-ranker@activity-weather-ranker --config repo_dir=/ABSOLUTE/PATH/activity-weather-ranker --config node_path=/ABSOLUTE/PATH/node
```

The server is then `plugin:weather-ranker:weather`; remove a manually added `weather` server first so it is not registered twice. Plugin `userConfig` needs a recent Claude Code release.
