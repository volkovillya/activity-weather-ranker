import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { Module, type DynamicModule } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { createGraphQLOptions } from './graphql/server';
import { WeatherMcpModule } from './mcp/mcp.module';
import type { LanguageModel } from 'ai';
import { AgentModule } from './agent/agent.module';
import { createChatModel, type AiConfig } from './agent/models';
import type { AuthConfig } from './auth/roles';
import type { CacheStatsService } from './services/cacheStats';
import type { FavoritesService } from './services/favoritesService';
import type { Logger } from './services/logger';
import {
  createRankingService,
  type RankingService,
  type RankingServiceDeps,
} from './services/rankingService';
import {
  AI_CONFIG,
  AUTH,
  CACHE_STATS,
  CHAT_MODEL,
  FAVORITES,
  LOCATION_SERVICE,
  LOGGER,
  RANKING_SERVICE,
  REQUEST_STATE_KEY,
} from './tokens';

/** What the app needs from outside: built in `main.ts`, or with fakes in tests. */
export interface AppDeps extends RankingServiceDeps {
  logger: Logger;
  cacheStats: Pick<CacheStatsService, 'getStats'>;
  favorites: Pick<FavoritesService, 'save' | 'list'>;
  auth: AuthConfig;
  /** Signs MCP confirmation state; without it, the save tool refuses to run. */
  requestStateKey?: string;
  /** The chat agent's model settings. Default: FakeModel (no LLM). */
  ai?: AiConfig;
  /** A model to use instead of the configured one (tests script their own FakeModel). */
  chatModel?: LanguageModel;
}

const DEFAULT_AI: AiConfig = {
  provider: 'fake',
  ollamaBaseUrl: 'http://127.0.0.1:11434/v1',
  maxTokens: 20_000,
};

/** Global, so later modules (MCP, agent) can inject the same providers. */
@Module({})
class CoreModule {}

@Module({})
export class AppModule {
  static register(deps: AppDeps): DynamicModule {
    return {
      module: AppModule,
      imports: [
        {
          module: CoreModule,
          global: true,
          providers: [
            { provide: LOGGER, useValue: deps.logger },
            { provide: RANKING_SERVICE, useFactory: () => createRankingService(deps) },
            { provide: LOCATION_SERVICE, useValue: deps.locationService },
            { provide: CACHE_STATS, useValue: deps.cacheStats },
            { provide: AUTH, useValue: deps.auth },
            { provide: FAVORITES, useValue: deps.favorites },
            { provide: REQUEST_STATE_KEY, useValue: deps.requestStateKey ?? null },
            { provide: AI_CONFIG, useValue: deps.ai ?? DEFAULT_AI },
            {
              provide: CHAT_MODEL,
              useFactory: () => deps.chatModel ?? createChatModel(deps.ai ?? DEFAULT_AI),
            },
          ],
          exports: [
            LOGGER,
            RANKING_SERVICE,
            LOCATION_SERVICE,
            CACHE_STATS,
            AUTH,
            FAVORITES,
            REQUEST_STATE_KEY,
            AI_CONFIG,
            CHAT_MODEL,
          ],
        },
        GraphQLModule.forRootAsync<ApolloDriverConfig>({
          driver: ApolloDriver,
          inject: [RANKING_SERVICE, LOGGER],
          useFactory: (rankingService: RankingService, logger: Logger) => ({
            ...createGraphQLOptions({ rankingService, logger }),
            path: '/graphql',
            // The resolvers throw GraphQLErrors, never Nest HttpExceptions; keep formatError as is.
            autoTransformHttpErrors: false,
          }),
        }),
        WeatherMcpModule,
        AgentModule,
      ],
    };
  }
}
