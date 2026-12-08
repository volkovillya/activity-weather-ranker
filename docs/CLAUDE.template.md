<!--
CLAUDE.md template for TypeScript backend / full-stack projects.
Fill every {{placeholder}}, delete lines that don't apply, then delete all HTML comments.
Keep only what Claude can't infer from the code. Target: under ~80 lines / ~1.5k tokens.
Link to docs instead of copying them; no `@` imports unless the file must load every session.
-->

# {{project-name}}

{{One or two sentences: what the system does, its entry points (e.g. GraphQL at `/graphql`, REST at `/api`, worker, CLI) and the main parts of the repo (e.g. `web/` is a Next.js client).}}

Read on demand, don't duplicate here: {{`README.md` (setup, config)}}, {{`docs/DECISIONS.md` or ADRs (why things are built this way)}}, {{other docs worth knowing about}}.

## Commands

Use Node {{version}} ({{`.nvmrc`, `engines` or `.tool-versions`}}). {{Why it matters, if a wrong version fails in a non-obvious way.}}

<!-- Only commands with non-obvious behaviour or side effects. -->

- `{{unit test command}}`: {{e.g. no network or database}}.
- `{{integration test command}}`: {{prerequisites, e.g. `docker compose up -d`; side effects, e.g. recreates the test database}}.
- `{{lint}}`, `{{typecheck}}` {{(scope, e.g. also cover `web/`)}}.
- `{{dev command(s)}}` {{(ports)}}.
- {{build/codegen/migration commands, and when they must be re-run}}.

Test in proportion to the change. For a backend change, run the tests that cover it plus the typecheck. For a UI change, run the frontend's tests and typecheck, and check the affected screen in the browser. Before finishing a significant stage, run the full set: lint, typecheck, unit and integration. Docs-only changes need only {{the formatter check, e.g. `npx prettier --check <file>`}}. Always report the real output of whatever was run.

## Architecture rules

<!-- The invariants a newcomer would break: layering, the shared use case/service, DI quirks,
data-consistency rules, transport-specific constraints. 3–8 bullets, each naming the file. -->

- {{e.g. `src/domain/` is pure: no I/O, no clock, no framework.}}
- {{e.g. `src/services/orderService.ts` is the one place for placing orders; API handlers and background jobs are thin adapters over it. Never copy business logic into an adapter, prompt or resource.}}
- {{e.g. DI: how providers are registered and injected, and what does not work.}}
- {{e.g. caching/consistency rules that must not change without a test proving the new behaviour.}}
- Validate untrusted input with {{Zod}} at the boundary (env, upstream APIs, request arguments, tool and agent schemas). Client-facing errors use fixed codes from {{errors file}} and never leak internals.
- Tests never call real external services or a real LLM. Use {{fixtures, fakes, FakeModel}}.

## Conventions

- {{Language/module system/formatter, e.g. strict TypeScript, ESM, Prettier.}} Code, comments, docs and commit messages are in {{English}}.
- Prefer small changes in existing files over new abstractions or layers.
- Record a real design decision in {{`docs/DECISIONS.md`}} as part of the same change.

## Security

- The app and tests may load {{`.env` files}}. Their contents must never enter the agent's context, output or logs. Don't open, print or `cat` them, or other secrets (API keys, tokens, `~/.ssh`), unless the user approves it for a specific need. To check a setting, look at its name only (e.g. `grep -c '^NAME=' .env`). Document new settings in {{`.env.example`}} with safe values only.
- Authorization is enforced in {{guards/middleware location}} on every call. Descriptions, annotations, prompts and UI visibility are not security boundaries.
- {{Project-specific rules, e.g. data classes that must never be logged, allowed hosts, tenant isolation.}}

## What needs human approval

Do these without asking: read code, run the commands above except migrations, edit files within the task or stage the user approved.

Ask first, and wait for an explicit yes, before:

- adding, removing or upgrading a dependency;
- running database migrations, unless the approved task covers them and they target a disposable local or test database;
- changing a public contract or core rule: {{e.g. API schema, MCP tool names and schemas, DB schema or migrations, event formats, pricing or scoring rules}};
- deleting files, or work beyond the approved task or stage;
- calling external services other than {{allowed upstreams}};
- any git write: staging (`git add`), commit, branch, merge, rebase, amend, tag, push.

For multi-stage work: do one stage, stop, report what changed and the real test output, and wait for approval before the next stage.

## Commits and pushes

- Commit only when the user asks, and on the branch they name. Never push, merge or open a PR unless explicitly told to, each time. Never force-push or rewrite pushed history.
- Stage files by explicit path, never `git add -A`, `git add .` or `git commit -a`. Before committing, show `git diff --cached --name-status` and check the staged diff for secrets and unrelated files.
- {{Commit message style, e.g. imperative subject under 72 chars; Conventional Commits; ticket prefix.}}
- {{Attribution policy: keep or omit `Co-Authored-By` lines.}}
- {{Generated files never to commit, e.g. `web/AGENTS.md`.}}
