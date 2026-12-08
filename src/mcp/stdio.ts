import { NestFactory } from '@nestjs/core';
import { McpStdioLogger, McpStdioServer } from '@nestjs/mcp';
import pino from 'pino';
import { AppModule } from '../app.module';
import { loadConfig } from '../config';
import { createAppDeps } from '../deps';

/**
 * The MCP server over stdio, for a host (Claude Code, Claude Desktop, MCP Inspector) that starts
 * it as a child process. stdin and stdout carry newline-delimited JSON-RPC, so nothing else may
 * write to stdout: pino and Nest's own logger both write to stderr, which hosts keep as a log.
 * No HTTP server is started: this is an application context, not an application.
 */
async function main(): Promise<void> {
  try {
    process.loadEnvFile(); // a local .env in the working directory, when there is one
  } catch {
    // No .env file: hosts pass configuration as environment variables.
  }
  const config = loadConfig();
  const logger = pino({ name: 'activity-weather-ranker-mcp' }, pino.destination(2));
  const { deps, pool } = createAppDeps(config, logger);

  const app = await NestFactory.createApplicationContext(AppModule.register(deps), {
    logger: new McpStdioLogger(),
  });
  logger.info({}, 'mcp.stdio.started');

  await app.get(McpStdioServer).listen(); // resolves when the host closes stdin
  await app.close();
  await pool.end();
  logger.info({}, 'mcp.stdio.stopped');
}

main().catch((error: unknown) => {
  // stderr only: stdout belongs to the protocol. Config errors never contain secret values.
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
