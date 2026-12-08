import type { AddressInfo } from 'node:net';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { sql } from 'drizzle-orm';
import { createApp } from '../../src/app';
import type { AuthConfig } from '../../src/auth/roles';
import { FavoritesTools } from '../../src/mcp/favorites.tools';
import { createFavoritesService } from '../../src/services/favoritesService';
import { silentLogger } from '../../src/services/logger';
import { makeWeek } from '../unit/domain/makeDay';
import { insertLocation, openTestDb, truncateAll, WARSAW } from './support/database';

/**
 * Saving a favorite city with human confirmation (MCP elicitation, "input required" results):
 * a real Nest app over HTTP and real Postgres; only geocoding and the forecast are faked.
 */

const AUTH: AuthConfig = {
  userApiKey: 'u'.repeat(32),
  adminApiKey: 'a'.repeat(32),
  stdioRole: 'user',
};
const REQUEST_STATE_KEY = 'k'.repeat(32);
const PLACE = 'Krakow, Lesser Poland, Poland';

const { db, pool } = openTestDb();
const favorites = createFavoritesService(db);
const locationService = { resolveLocation: jest.fn(() => Promise.resolve(WARSAW)) };

let app: NestExpressApplication;
let url: string;

beforeAll(async () => {
  app = await createApp({
    logger: silentLogger,
    auth: AUTH,
    requestStateKey: REQUEST_STATE_KEY,
    favorites,
    locationService,
    cacheStats: { getStats: () => Promise.reject(new Error('unused')) },
    forecastService: {
      getWeek: () => Promise.resolve({ days: makeWeek([{}]), fetchedAt: new Date(), stale: false }),
    },
  });
  await app.listen(0, '127.0.0.1');
  url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/mcp`;
});

beforeEach(async () => {
  await truncateAll(db);
  await insertLocation(db); // the stored place the fake geocoder resolves to (Krakow)
  locationService.resolveLocation.mockClear();
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

const rowCount = async () =>
  (await db.execute<{ n: number }>(sql`select count(*)::int as n from favorite_cities`)).rows[0]!.n;

type Answer =
  { action: 'accept'; content: { confirm: boolean } } | { action: 'decline' | 'cancel' };

/** A client whose "user" answers every confirmation with `answer`; records what it was asked. */
async function connect(answer: Answer | null) {
  const asked: string[] = [];
  const client = new Client(
    { name: 'test', version: '0.0.0' },
    {
      // Negotiate the 2026-07-28 revision: its "input required" results carry the question.
      versionNegotiation: { mode: 'auto' },
      ...(answer && { capabilities: { elicitation: { form: {} } } }),
    },
  );
  if (answer) {
    client.setRequestHandler('elicitation/create', (request) => {
      asked.push((request.params as { message: string }).message);
      return Promise.resolve(answer);
    });
  }
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { Authorization: `Bearer ${AUTH.userApiKey}` } },
    }),
  );
  return { client, asked };
}

const save = (client: Client, args: Record<string, unknown> = { city: 'Krakow' }) =>
  client.callTool({ name: 'save_favorite_city', arguments: args });

describe('save_favorite_city over HTTP', () => {
  it('asks first, and saves exactly one row when the user accepts', async () => {
    const { client, asked } = await connect({ action: 'accept', content: { confirm: true } });
    try {
      const result = await save(client);

      expect(asked).toEqual([`Save ${PLACE} as a favorite city?`]);
      expect(result.structuredContent).toEqual({ saved: true, alreadySaved: false, place: PLACE });
      expect(await rowCount()).toBe(1);
      // The second round used the location from the signed state: one geocoding, not two.
      expect(locationService.resolveLocation).toHaveBeenCalledTimes(1);

      const list = await client.callTool({ name: 'list_favorite_cities', arguments: {} });
      expect(list.structuredContent).toMatchObject({ favorites: [{ name: 'Krakow' }] });
    } finally {
      await client.close();
    }
  });

  it('is idempotent: confirming the same city again changes nothing', async () => {
    const { client } = await connect({ action: 'accept', content: { confirm: true } });
    try {
      await save(client);
      const again = await save(client);

      expect(again.structuredContent).toEqual({ saved: true, alreadySaved: true, place: PLACE });
      expect(await rowCount()).toBe(1);
    } finally {
      await client.close();
    }
  });

  it.each([
    ['declines', { action: 'decline' } as const, 'declined'],
    ['cancels', { action: 'cancel' } as const, 'cancelled'],
    ['answers no', { action: 'accept', content: { confirm: false } } as const, 'declined'],
  ])('writes nothing when the user %s', async (_, answer, reason) => {
    const { client } = await connect(answer);
    try {
      const result = await save(client);

      expect(result.structuredContent).toEqual({
        saved: false,
        alreadySaved: false,
        place: PLACE,
        reason,
      });
      expect(await rowCount()).toBe(0);
    } finally {
      await client.close();
    }
  });

  it('rejects `confirmed: true` from the model: the answer only comes from the user', async () => {
    const { client, asked } = await connect({ action: 'accept', content: { confirm: true } });
    try {
      const result = await save(client, { city: 'Krakow', confirmed: true });

      expect(result.isError).toBe(true);
      expect(asked).toEqual([]);
      expect(await rowCount()).toBe(0);
    } finally {
      await client.close();
    }
  });

  it('writes nothing for a client that cannot ask the user', async () => {
    const { client } = await connect(null);
    try {
      const outcome = await save(client).then(
        (result) => (result.isError ? 'tool error' : 'saved'),
        () => 'rejected',
      );

      expect(outcome).not.toBe('saved');
      expect(await rowCount()).toBe(0);
    } finally {
      await client.close();
    }
  });
});

describe('the signed confirmation state', () => {
  /** The tool on its own, called the way @nestjs/mcp calls it (round 1, then round 2). */
  const tools = new FavoritesTools(AUTH, favorites, locationService, REQUEST_STATE_KEY);
  const ACCEPT = { confirm: { action: 'accept', content: { confirm: true } } };

  function context(role: 'user' | 'admin', round2?: { state: string | undefined }) {
    return {
      transport: 'http',
      request: { caller: { role } },
      server: {
        mcpReq: {
          inputResponses: round2 ? ACCEPT : undefined,
          requestState: () => round2?.state,
        },
      },
    } as never;
  }

  async function firstRound(city = 'Krakow') {
    const result = (await tools.saveFavoriteCity({ city }, context('user'))) as {
      requestState: string;
    };
    return result.requestState;
  }

  const secondRound = (
    state: string | undefined,
    city = 'Krakow',
    role: 'user' | 'admin' = 'user',
  ) => tools.saveFavoriteCity({ city }, context(role, { state }));

  afterEach(() => {
    jest.useRealTimers();
  });

  it('accepts its own state, untouched', async () => {
    await expect(secondRound(await firstRound())).resolves.toMatchObject({ saved: true });
  });

  it.each([
    ['missing', () => undefined],
    ['tampered', (state: string) => state.slice(0, -2) + (state.endsWith('A') ? 'BB' : 'AA')],
    ['forged', () => 'v1.eyJwIjp7fX0.AAAA'],
  ])('rejects a %s state and writes nothing', async (_, change) => {
    const state = await firstRound();
    await expect(secondRound(change(state))).rejects.toThrow(/missing, expired or invalid/);
    expect(await rowCount()).toBe(0);
  });

  it('rejects a state older than 2 minutes', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    const state = await firstRound();
    jest.setSystemTime(Date.now() + 121_000);

    await expect(secondRound(state)).rejects.toThrow(/missing, expired or invalid/);
    expect(await rowCount()).toBe(0);
  });

  it.each([
    ['another city', 'Biarritz', 'user'],
    ['another role', 'Krakow', 'admin'],
  ] as const)('rejects a confirmation replayed for %s', async (_, city, role) => {
    const state = await firstRound();
    await expect(secondRound(state, city, role)).rejects.toThrow(/different request/);
    expect(await rowCount()).toBe(0);
  });
});
