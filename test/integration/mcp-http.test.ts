import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createApp } from '../../src/app';
import type { AuthConfig } from '../../src/auth/roles';
import { RolesGuard } from '../../src/auth/roles.guard';
import { AdminTools } from '../../src/mcp/admin.tools';
import type { CacheStats } from '../../src/services/cacheStats';
import { silentLogger } from '../../src/services/logger';
import { makeWeek } from '../unit/domain/makeDay';
import { unusedFavorites } from './support/unused';

/**
 * MCP over real Streamable HTTP: the API-key guard on the /mcp route, the Host/Origin checks,
 * and role-based tool visibility and enforcement. Services are faked; no database needed.
 */

const AUTH: AuthConfig = {
  userApiKey: 'u'.repeat(32),
  adminApiKey: 'a'.repeat(32),
  stdioRole: 'user',
};
const STATS: CacheStats = {
  locations: 3,
  lookups: 4,
  forecastDays: 21,
  oldestFetchedAt: '2026-11-16T10:00:00.000Z',
  newestFetchedAt: '2026-11-16T11:00:00.000Z',
};

let app: NestExpressApplication;
let url: string;

beforeAll(async () => {
  app = await createApp({
    logger: silentLogger,
    auth: AUTH,
    cacheStats: { getStats: () => Promise.resolve(STATS) },
    favorites: unusedFavorites,
    locationService: {
      resolveLocation: () =>
        Promise.resolve({
          id: 1,
          name: 'Biarritz',
          country: 'France',
          admin1: null,
          latitude: 43.48,
          longitude: -1.56,
          timezone: 'Europe/Paris',
        }),
    },
    forecastService: {
      getWeek: () =>
        Promise.resolve({
          days: makeWeek([{}, {}, {}, {}, {}, {}, {}]),
          fetchedAt: new Date(),
          stale: false,
        }),
    },
  });
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;
  url = `http://127.0.0.1:${port}/mcp`;
});

afterAll(() => app.close());

/** An SDK client over Streamable HTTP, sending the given key. */
async function connect(key: string) {
  const client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { Authorization: `Bearer ${key}` } },
    }),
  );
  return client;
}

/** A raw JSON-RPC request, to look at HTTP status codes and headers. */
const post = (headers: Record<string, string>) =>
  fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });

describe('authentication', () => {
  it.each([
    ['no key', {}],
    ['a wrong key', { authorization: `Bearer ${'x'.repeat(32)}` }],
    ['a key without the Bearer scheme', { authorization: AUTH.userApiKey! }],
  ])('answers %s with 401 and a Bearer challenge', async (_, headers) => {
    const response = await post(headers);

    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toBe('Bearer');
  });

  it('rejects a browser page from another origin, even with a valid key', async () => {
    const response = await post({
      authorization: `Bearer ${AUTH.userApiKey}`,
      origin: 'https://evil.example',
    });

    expect(response.status).toBe(403);
  });
});

describe('roles', () => {
  it('shows a user the weather tools but not the admin tool, and refuses it by name', async () => {
    const client = await connect(AUTH.userApiKey!);
    try {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual([
        'get_activity_rankings',
        'get_best_days',
        'list_favorite_cities',
        'save_favorite_city',
      ]);

      const result = await client
        .callTool({ name: 'get_cache_stats', arguments: {} })
        .catch((error: Error) => ({
          isError: true,
          content: [{ type: 'text', text: error.message }],
        }));
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toMatch(/get_cache_stats/);
    } finally {
      await client.close();
    }
  });

  it('lets the admin list and call the admin tool', async () => {
    const client = await connect(AUTH.adminApiKey!);
    try {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toContain('get_cache_stats');

      const result = await client.callTool({ name: 'get_cache_stats', arguments: {} });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toEqual(STATS);
    } finally {
      await client.close();
    }
  });

  it('enforces the role on the call itself, whatever the client was shown', () => {
    // RolesGuard on its own, with the user's identity as ApiKeyGuard would have set it: the
    // visibility filter is not what stops a user.
    const guard = new RolesGuard(new Reflector(), AUTH);
    const call = (role: 'user' | 'admin') => {
      const context = new ExecutionContextHost(
        [{}, { transport: 'http', request: { caller: { role } } }],
        AdminTools,
        // The handler is only used as a metadata key (where @Roles is stored), never called.
        Reflect.get(AdminTools.prototype, 'getCacheStats'),
      );
      context.setType('mcp');
      return () => guard.canActivate(context);
    };

    expect(call('user')).toThrow(ForbiddenException);
    expect(call('admin')()).toBe(true);
  });
});
