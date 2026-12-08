import { ApolloDriver, type ApolloDriverConfig } from '@nestjs/apollo';
import { Module, type DynamicModule } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { createGraphQLOptions } from './graphql/server';
import { WeatherMcpModule } from './mcp/mcp.module';
import type { Logger } from './services/logger';
import {
  createRankingService,
  type RankingService,
  type RankingServiceDeps,
} from './services/rankingService';
import { LOCATION_SERVICE, LOGGER, RANKING_SERVICE } from './tokens';

/** What the app needs from outside: built in `main.ts`, or with fakes in tests. */
export interface AppDeps extends RankingServiceDeps {
  logger: Logger;
}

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
          ],
          exports: [LOGGER, RANKING_SERVICE, LOCATION_SERVICE],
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
      ],
    };
  }
}
