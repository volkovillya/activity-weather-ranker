import { Module } from '@nestjs/common';
import { McpModule } from '@nestjs/mcp';
import { WeatherPrompts } from './weather.prompts';
import { WeatherResources } from './weather.resources';
import { WeatherTools } from './weather.tools';

/** The MCP server: its identity, and the providers whose tools, resources and prompts it serves. */
@Module({
  imports: [
    McpModule.forRoot({
      name: 'activity-weather-ranker',
      version: '0.1.0',
      instructions:
        'Weather-based rankings of the next 7 days for skiing, surfing and sightseeing. ' +
        'Always use the tool results for scores and ranks; never estimate them yourself.',
      // No HTTP endpoint yet: this stage serves MCP over stdio only (Streamable HTTP comes later).
      path: false,
    }),
  ],
  providers: [WeatherTools, WeatherResources, WeatherPrompts],
})
export class WeatherMcpModule {}
