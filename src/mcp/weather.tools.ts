import { Inject, Injectable } from '@nestjs/common';
import { AgentFunction } from '@nestjs/ai';
import { Tool } from '@nestjs/mcp';
import type { ToolAnnotations } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { ACTIVITIES, type Activity } from '../domain/types';
import type { CityRankings, RankingService } from '../services/rankingService';
import { RANKING_SERVICE } from '../tokens';
import { withClientErrors } from './errors';

// ---------- Schemas: Zod validates every call; its JSON Schema is what `tools/list` shows ----------

const city = z
  .string()
  .describe(
    'City or town name, optionally with region or country, e.g. "Biarritz" or "Paris, Texas".',
  );

const activity = z
  .enum(ACTIVITIES)
  .describe('The activity to rank: SKIING, SURFING, OUTDOOR_SIGHTSEEING or INDOOR_SIGHTSEEING.');

const daySchema = z.object({
  date: z.string().describe("YYYY-MM-DD in the location's time zone."),
  score: z.number().int().describe('0-100; higher is better. Comparable only within one activity.'),
  rank: z.number().int().describe('1 = best day of the week for this activity; ties share a rank.'),
  reasons: z.array(z.string()).describe('What produced the score, in plain words.'),
});

/**
 * A nullable string whose JSON Schema is `anyOf: [{type: string}, {type: null}]`, which every
 * client can map. `.nullable()` and `z.union([z.string(), z.null()])` both produce
 * `type: ["string", "null"]`: valid JSON Schema, but single-`type` dialects (e.g. the OpenAPI
 * subset some model providers use) reject it. Zod keeps a `z.literal(null)` branch separate.
 */
export const nullableString = () => z.union([z.string(), z.literal(null)]);

const locationSchema = z.object({
  name: z.string(),
  country: nullableString(),
  admin1: nullableString().describe('Region or state.'),
  timezone: z.string(),
});

const unavailableReason = z
  .enum(['NO_MARINE_DATA', 'MARINE_TEMPORARILY_UNAVAILABLE', 'INCOMPLETE_DATA'])
  .nullable()
  .describe('Why the activity cannot be judged; never means bad weather. Null when available.');

const rankingsOutput = z.object({
  location: locationSchema,
  fetchedAt: z.string().describe('ISO-8601: when the oldest of the seven days was fetched.'),
  stale: z.boolean().describe('True when a refresh failed and older stored weather is served.'),
  activities: z.array(
    z.object({
      activity: z.enum(ACTIVITIES),
      available: z.boolean(),
      unavailableReason,
      days: z.array(daySchema).describe('The 7 days in date order; empty when unavailable.'),
    }),
  ),
});

const bestDaysOutput = z.object({
  location: locationSchema,
  activity: z.enum(ACTIVITIES),
  available: z.boolean(),
  unavailableReason,
  bestDays: z.array(daySchema).describe('Best first (by rank, then date); empty when unavailable.'),
});

// One schema per tool, shared by MCP (@Tool) and the chat agent (@AgentFunction).
const rankingsInput = z.object({ city }).strict();
const bestDaysInput = z
  .object({
    city,
    activity,
    limit: z.number().int().min(1).max(7).default(3).describe('How many days to return (1-7).'),
  })
  .strict();

const RANKINGS_DESCRIPTION =
  'Scores and ranks each of the next 7 days (in the location time zone) for skiing, surfing, ' +
  'outdoor sightseeing and indoor sightseeing, with the reasons behind each score. Use it for ' +
  'an overview of a whole week; prefer get_best_days when only the best days of one activity matter.';
const BEST_DAYS_DESCRIPTION =
  'The best days of the next 7 for one activity in a city, best first, with score, rank and ' +
  'reasons. If the activity cannot be judged there (e.g. surfing inland), says why instead.';

/** Hints for the host (e.g. whether to ask before calling). They are not a security boundary. */
const READ_ONLY: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  // The city is free text resolved against Open-Meteo, an external system.
  openWorldHint: true,
};

// ---------- Tools ----------

/**
 * Adapters over the shared ranking use case (the same `getRankings` that GraphQL calls), served
 * twice: to MCP clients (`@Tool`) and to our own chat agent (`@AgentFunction`). The decorators
 * only record metadata; `@nestjs/mcp` and `@nestjs/ai` find these methods at startup.
 */
@Injectable()
export class WeatherTools {
  constructor(@Inject(RANKING_SERVICE) private readonly rankingService: RankingService) {}

  @Tool({
    name: 'get_activity_rankings',
    title: 'Activity rankings for a city',
    description: RANKINGS_DESCRIPTION,
    inputSchema: rankingsInput,
    outputSchema: rankingsOutput,
    annotations: READ_ONLY,
  })
  @AgentFunction({
    name: 'get_activity_rankings',
    description: RANKINGS_DESCRIPTION,
    inputSchema: rankingsInput,
  })
  async getActivityRankings({ city }: { city: string }): Promise<z.infer<typeof rankingsOutput>> {
    const rankings = await this.rankings(city);
    return {
      location: pickLocation(rankings),
      fetchedAt: rankings.fetchedAt.toISOString(),
      stale: rankings.stale,
      activities: rankings.activities,
    };
  }

  @Tool({
    name: 'get_best_days',
    title: 'Best days for one activity',
    description: BEST_DAYS_DESCRIPTION,
    inputSchema: bestDaysInput,
    outputSchema: bestDaysOutput,
    annotations: READ_ONLY,
  })
  @AgentFunction({
    name: 'get_best_days',
    description: BEST_DAYS_DESCRIPTION,
    inputSchema: bestDaysInput,
  })
  async getBestDays(args: {
    city: string;
    activity: Activity;
    limit: number;
  }): Promise<z.infer<typeof bestDaysOutput>> {
    const rankings = await this.rankings(args.city);
    const ranking = rankings.activities.find((a) => a.activity === args.activity)!;
    const bestDays = [...ranking.days]
      .sort((a, b) => a.rank - b.rank || a.date.localeCompare(b.date))
      .slice(0, args.limit);
    return {
      location: pickLocation(rankings),
      activity: ranking.activity,
      available: ranking.available,
      unavailableReason: ranking.unavailableReason,
      bestDays,
    };
  }

  /** Known failures become tool errors with the same fixed wording as GraphQL; others stay masked. */
  private rankings(city: string): Promise<CityRankings> {
    return withClientErrors(() => this.rankingService.getRankings(city));
  }
}

function pickLocation({ location }: CityRankings) {
  return {
    name: location.name,
    country: location.country,
    admin1: location.admin1,
    timezone: location.timezone,
  };
}
