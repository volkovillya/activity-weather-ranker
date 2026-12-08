import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { connectMcpClient } from '@nestjs/mcp/testing';
import { AppModule } from '../../src/app.module';
import { rankActivities } from '../../src/domain/rank';
import { LocationNotFoundError, UpstreamUnavailableError } from '../../src/services/errors';
import { silentLogger } from '../../src/services/logger';
import { makeWeek } from '../unit/domain/makeDay';

/**
 * The MCP server through an in-memory client: real Nest wiring, real `@nestjs/mcp` and SDK
 * (JSON-RPC, schema validation, result building), with the location and forecast services
 * faked. Their own behaviour, with Postgres and Open-Meteo, is covered by the other suites.
 */

const BIARRITZ = {
  id: 3032797,
  name: 'Biarritz',
  country: 'France',
  admin1: 'New Aquitaine',
  latitude: 43.48,
  longitude: -1.56,
  timezone: 'Europe/Paris',
};
// Surfing scores differ across the week; the baseline day has waves, swell and light wind.
const WEEK = makeWeek([
  { waveHeightMaxM: 0.5 },
  {},
  { swellPeriodMaxS: 6 },
  {},
  { windSpeedMaxKmh: 30 },
  { waveHeightMaxM: 3 },
  {},
]);

// The SDK client type as @nestjs/mcp returns it (its ESM typings, not the CommonJS ones).
type Client = Awaited<ReturnType<typeof connectMcpClient>>;

let app: INestApplicationContext;
let client: Client;

beforeAll(async () => {
  app = await NestFactory.createApplicationContext(
    AppModule.register({
      logger: silentLogger,
      locationService: {
        resolveLocation: (query) => {
          if (query === 'Atlantis') return Promise.reject(new LocationNotFoundError(query));
          if (query === 'Offline') return Promise.reject(new UpstreamUnavailableError('down'));
          if (query === 'Broken') return Promise.reject(new Error('secret internal detail'));
          return Promise.resolve(BIARRITZ);
        },
      },
      forecastService: {
        getWeek: () =>
          Promise.resolve({
            days: WEEK,
            fetchedAt: new Date('2026-11-16T10:00:00Z'),
            stale: false,
          }),
      },
    }),
    { logger: false },
  );
  client = await connectMcpClient(app);
});

afterAll(async () => {
  await client.close();
  await app.close();
});

/** The text of a tool result's first content block. */
const text = (result: Awaited<ReturnType<Client['callTool']>>) =>
  (result.content as { type: string; text: string }[])[0]?.text;

describe('tools/list', () => {
  it('advertises both tools with strict JSON Schemas and read-only hints', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['get_activity_rankings', 'get_best_days']);

    const bestDays = tools.find((t) => t.name === 'get_best_days')!;
    expect(bestDays.inputSchema).toMatchObject({
      type: 'object',
      required: ['city', 'activity'],
      additionalProperties: false,
      properties: {
        activity: { enum: ['SKIING', 'SURFING', 'OUTDOOR_SIGHTSEEING', 'INDOOR_SIGHTSEEING'] },
      },
    });
    expect(bestDays.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(bestDays.outputSchema).toBeDefined();
  });
});

describe('tools/call', () => {
  it('returns the same rankings as the domain, as structured content', async () => {
    const result = await client.callTool({
      name: 'get_activity_rankings',
      arguments: { city: 'Biarritz' },
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      location: {
        name: 'Biarritz',
        country: 'France',
        admin1: 'New Aquitaine',
        timezone: 'Europe/Paris',
      },
      fetchedAt: '2026-11-16T10:00:00.000Z',
      stale: false,
      activities: rankActivities(WEEK),
    });
  });

  it('returns the best days of one activity, best first', async () => {
    const result = await client.callTool({
      name: 'get_best_days',
      arguments: { city: 'Biarritz', activity: 'SURFING', limit: 2 },
    });

    const surfing = rankActivities(WEEK).find((a) => a.activity === 'SURFING')!;
    const expected = [...surfing.days].sort(
      (a, b) => a.rank - b.rank || a.date.localeCompare(b.date),
    );
    expect(result.structuredContent).toMatchObject({
      activity: 'SURFING',
      available: true,
      bestDays: expected.slice(0, 2),
    });
  });

  it.each([
    ['a missing city', {}],
    ['an unknown activity', { city: 'Biarritz', activity: 'GOLF' }],
    ['an extra argument', { city: 'Biarritz', activity: 'SURFING', confirmed: true }],
  ])('rejects %s before the method runs', async (_, args) => {
    const result = await client.callTool({ name: 'get_best_days', arguments: args });

    expect(result.isError).toBe(true);
    expect(text(result)).toMatch(/^Input validation error/);
  });

  it.each([
    ['an empty city', '  ', 'city must not be empty'],
    ['an unknown place', 'Atlantis', 'No location found for "Atlantis"'],
    [
      'an upstream outage',
      'Offline',
      'Weather data is temporarily unavailable. Please try again later.',
    ],
    ['an unexpected failure, masked', 'Broken', 'Internal server error'],
  ])('reports %s as a tool error with fixed wording', async (_, city, message) => {
    const result = await client.callTool({ name: 'get_activity_rankings', arguments: { city } });

    expect(result.isError).toBe(true);
    expect(text(result)).toBe(message);
  });
});
