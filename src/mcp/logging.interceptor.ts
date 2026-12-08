import {
  HttpException,
  Inject,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { McpExecutionContext } from '@nestjs/mcp';
import { tap, type Observable } from 'rxjs';
import { callerRole, type AuthConfig } from '../auth/roles';
import type { Logger } from '../services/logger';
import { AUTH, LOGGER } from '../tokens';

/**
 * One log event per MCP call (tool, resource or prompt): what was called, by which role, over
 * which transport, how long it took and how it ended. Arguments and keys are never logged.
 * Registered globally, so it leaves every other kind of call (HTTP, GraphQL) alone.
 */
@Injectable()
export class McpLoggingInterceptor implements NestInterceptor {
  constructor(
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(AUTH) private readonly auth: AuthConfig,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType<string>() !== 'mcp') return next.handle();

    const call = McpExecutionContext.create(context).getContext();
    const fields = {
      kind: call.kind,
      // Not `name`: pino already uses that key for the logger's name.
      primitive: call.name,
      transport: call.transport,
      role: callerRole(call, this.auth) ?? 'none',
    };
    const started = performance.now();
    const ms = () => Math.round(performance.now() - started);

    return next.handle().pipe(
      tap({
        next: () => this.logger.info({ ...fields, ms: ms(), outcome: 'ok' }, 'mcp.call'),
        error: (error: unknown) =>
          this.logger.warn(
            {
              ...fields,
              ms: ms(),
              outcome: 'error',
              status: error instanceof HttpException ? error.getStatus() : 500,
            },
            'mcp.call',
          ),
      }),
    );
  }
}
