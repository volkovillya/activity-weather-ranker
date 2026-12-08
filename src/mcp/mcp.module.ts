import { Module, UseGuards } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { McpModule } from '@nestjs/mcp';
import { ApiKeyGuard } from '../auth/api-key.guard';
import { callerRole, type AuthConfig } from '../auth/roles';
import { AUTH } from '../tokens';
import { ADMIN_TOOLS, AdminTools } from './admin.tools';
import { FavoritesTools } from './favorites.tools';
import { McpLoggingInterceptor } from './logging.interceptor';
import { WeatherPrompts } from './weather.prompts';
import { WeatherResources } from './weather.resources';
import { WeatherTools } from './weather.tools';

/** The MCP server: its identity, and the providers whose tools, resources and prompts it serves. */
@Module({
  imports: [
    McpModule.forRootAsync({
      // Streamable HTTP at /mcp, next to /graphql. Every request needs an API key (401 without).
      path: 'mcp',
      decorators: [UseGuards(ApiKeyGuard)],
      inject: [AUTH],
      useFactory: (auth: AuthConfig) => ({
        name: 'activity-weather-ranker',
        version: '0.1.0',
        instructions:
          'Weather-based rankings of the next 7 days for skiing, surfing and sightseeing. ' +
          'Always use the tool results for scores and ranks; never estimate them yourself.',
        // Stateless by default: each request is served on its own, so no session to share.
        // Only localhost names in the Host header (DNS rebinding); Origin defaults to localhost.
        http: { allowedHosts: ['localhost', '127.0.0.1'] },
        // Visibility only: callers without the admin role are not shown admin tools.
        // RolesGuard still refuses them on every call, listed or not.
        filter: (primitives, serving) =>
          callerRole(serving, auth) === 'admin'
            ? {}
            : { tools: primitives.tools.filter((tool) => !ADMIN_TOOLS.has(tool.name)) },
      }),
    }),
  ],
  providers: [
    WeatherTools,
    WeatherResources,
    WeatherPrompts,
    AdminTools,
    FavoritesTools,
    { provide: APP_INTERCEPTOR, useClass: McpLoggingInterceptor },
  ],
})
export class WeatherMcpModule {}
