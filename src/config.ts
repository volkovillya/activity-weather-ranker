import { z } from 'zod';

// Environment variables are strings. Only plain digit strings are accepted, so values such as
// "", "-1", "1.5" or " 60" are rejected instead of being coerced into a surprising number.
const nonNegativeInt = z
  .string()
  .regex(/^\d+$/, 'must be a non-negative integer')
  .transform(Number);

const positiveInt = nonNegativeInt.refine((n) => n > 0, 'must be greater than 0');

const httpUrl = z.url({ protocol: /^https?$/, error: 'must be an http(s) URL' });

/** A shared secret: long enough that it cannot be guessed (e.g. `openssl rand -hex 32`). */
const apiKey = z.string().min(32, 'must be at least 32 characters').optional();

const EnvSchema = z
  .object({
    DATABASE_URL: z.url({
      protocol: /^postgres(ql)?$/,
      error: (issue) => (issue.input === undefined ? 'is required' : 'must be a postgres:// URL'),
    }),
    PORT: positiveInt.refine((n) => n <= 65535, 'must be a valid port').default(4000),
    FORECAST_TTL_SECONDS: nonNegativeInt.default(3600),
    MARINE_RETRY_SECONDS: nonNegativeInt.default(300),
    UPSTREAM_TIMEOUT_MS: positiveInt.default(3000),
    // Upstream operations (a geocode, or a refresh's weather and marine calls) at once per process.
    UPSTREAM_MAX_CONCURRENT: positiveInt.default(10),
    // Positive on purpose: in Postgres and node-postgres, 0 means "wait forever".
    DB_CONNECTION_TIMEOUT_MS: positiveInt.default(5000),
    DB_STATEMENT_TIMEOUT_MS: positiveInt.default(5000),
    // node-postgres's own default, made explicit: instances × pool size must fit max_connections.
    DB_POOL_MAX: positiveInt.default(10),
    GEOCODING_BASE_URL: httpUrl.default('https://geocoding-api.open-meteo.com'),
    FORECAST_BASE_URL: httpUrl.default('https://api.open-meteo.com'),
    MARINE_BASE_URL: httpUrl.default('https://marine-api.open-meteo.com'),
    // API keys for MCP over HTTP. Without both, /mcp refuses every request.
    USER_API_KEY: apiKey,
    ADMIN_API_KEY: apiKey,
    // The stdio server's key: the admin key makes it admin; anything else, or none, makes it a user.
    MCP_API_KEY: z.string().optional(),
    // Signs the state of an MCP confirmation round trip (saving a favorite city).
    REQUEST_STATE_KEY: apiKey,
    // The chat agent's model: `fake` (FakeModel, no LLM) or `ollama` (a local model).
    AI_PROVIDER: z.enum(['fake', 'ollama']).default('fake'),
    // The model's name in Ollama, e.g. qwen3. Required with AI_PROVIDER=ollama.
    AI_MODEL: z.string().min(1).optional(),
    OLLAMA_BASE_URL: httpUrl.default('http://127.0.0.1:11434/v1'),
    // Token budget of one chat request, over every model call it makes.
    AI_MAX_TOKENS: positiveInt.default(20_000),
  })
  .refine((e) => e.AI_PROVIDER !== 'ollama' || e.AI_MODEL !== undefined, {
    path: ['AI_MODEL'],
    message: 'is required when AI_PROVIDER is ollama',
  });

export interface Config {
  databaseUrl: string;
  port: number;
  forecastTtlSeconds: number;
  marineRetrySeconds: number;
  upstreamTimeoutMs: number;
  /** Upstream operations allowed at once in this process; beyond it, requests fall back at once. */
  upstreamMaxConcurrent: number;
  /** Time allowed to open a database connection (pool `connectionTimeoutMillis`). */
  dbConnectionTimeoutMs: number;
  /** Postgres `statement_timeout`, set on every pooled connection. */
  dbStatementTimeoutMs: number;
  /** Most connections this process's pool may open (pool `max`). */
  dbPoolMax: number;
  openMeteo: {
    geocodingBaseUrl: string;
    forecastBaseUrl: string;
    marineBaseUrl: string;
  };
  /** Bearer key for the `user` role on /mcp. */
  userApiKey?: string;
  /** Bearer key for the `admin` role on /mcp. */
  adminApiKey?: string;
  /** The key the stdio server runs with (from the host's environment). */
  mcpApiKey?: string;
  /** HMAC key for MCP confirmation state; without it, saving favorites is disabled. */
  requestStateKey?: string;
  ai: {
    provider: 'fake' | 'ollama';
    model?: string;
    ollamaBaseUrl: string;
    maxTokens: number;
  };
}

/**
 * Reads and validates configuration from environment variables.
 * Throws one error listing every invalid variable. Values are never echoed back,
 * so a malformed DATABASE_URL cannot leak its password into logs.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const result = EnvSchema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')} ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const e = result.data;
  return {
    databaseUrl: e.DATABASE_URL,
    port: e.PORT,
    forecastTtlSeconds: e.FORECAST_TTL_SECONDS,
    marineRetrySeconds: e.MARINE_RETRY_SECONDS,
    upstreamTimeoutMs: e.UPSTREAM_TIMEOUT_MS,
    upstreamMaxConcurrent: e.UPSTREAM_MAX_CONCURRENT,
    dbConnectionTimeoutMs: e.DB_CONNECTION_TIMEOUT_MS,
    dbStatementTimeoutMs: e.DB_STATEMENT_TIMEOUT_MS,
    dbPoolMax: e.DB_POOL_MAX,
    openMeteo: {
      geocodingBaseUrl: e.GEOCODING_BASE_URL,
      forecastBaseUrl: e.FORECAST_BASE_URL,
      marineBaseUrl: e.MARINE_BASE_URL,
    },
    userApiKey: e.USER_API_KEY,
    adminApiKey: e.ADMIN_API_KEY,
    mcpApiKey: e.MCP_API_KEY,
    requestStateKey: e.REQUEST_STATE_KEY,
    ai: {
      provider: e.AI_PROVIDER,
      model: e.AI_MODEL,
      ollamaBaseUrl: e.OLLAMA_BASE_URL,
      maxTokens: e.AI_MAX_TOKENS,
    },
  };
}
