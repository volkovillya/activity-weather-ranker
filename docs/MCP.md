# MCP server

The same NestJS app serves the API to AI hosts over the [Model Context Protocol](https://modelcontextprotocol.io) (`@nestjs/mcp`, spec revision 2026-07-28, 2025 clients served too). This stage serves it over **stdio** only: the host starts the server as a child process and talks JSON-RPC over stdin/stdout. Logs go to stderr.

## Tools

| Tool                    | Arguments                       | Returns                                                              |
| ----------------------- | ------------------------------- | -------------------------------------------------------------------- |
| `get_activity_rankings` | `city`                          | The same rankings as the GraphQL query: 4 activities × 7 days.       |
| `get_best_days`         | `city`, `activity`, `limit` 1–7 | The best days of one activity, best first, or why it is unavailable. |

Both call the shared `rankingService.getRankings` use case, are read-only, and validate their arguments strictly (unknown keys are rejected). Errors use the same wording as GraphQL.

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

Without `--cli`, the same command opens the web UI. Wrong data in the Inspector is a server bug; correct data there but a wrong tool choice in a host is a model/description issue.
