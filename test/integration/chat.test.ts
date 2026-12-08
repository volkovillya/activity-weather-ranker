import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { FakeModel, providerError, type FakeAnswer } from '@nestjs/ai/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createApp } from '../../src/app';
import type { AuthConfig } from '../../src/auth/roles';
import { rankActivities } from '../../src/domain/rank';
import { LocationNotFoundError } from '../../src/services/errors';
import { silentLogger } from '../../src/services/logger';
import { makeWeek } from '../unit/domain/makeDay';
import { unusedFavorites } from './support/unused';

/**
 * POST /chat end to end over HTTP, with no real LLM: FakeModel stands in for the model, and the
 * tools it calls run the real application code (here over faked location and forecast services).
 * These tests check the orchestration (tools offered, steps, limits, errors), not answer quality.
 */

const AUTH: AuthConfig = {
  userApiKey: 'u'.repeat(32),
  adminApiKey: 'a'.repeat(32),
  stdioRole: 'user',
};
const WEEK = makeWeek([{ waveHeightMaxM: 0.5 }, {}, { swellPeriodMaxS: 6 }, {}, {}, {}, {}]);
const getStats = jest.fn(() => Promise.reject(new Error('not offered to the agent')));

/** A running app whose chat model is `model` (the configured FakeModel agent when omitted). */
async function startApp(model?: FakeModel) {
  const app = await createApp({
    logger: silentLogger,
    auth: AUTH,
    cacheStats: { getStats },
    favorites: unusedFavorites,
    chatModel: model,
    locationService: {
      resolveLocation: (query) =>
        query === 'Atlantis'
          ? Promise.reject(new LocationNotFoundError(query))
          : Promise.resolve({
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
      getWeek: () => Promise.resolve({ days: WEEK, fetchedAt: new Date(), stale: false }),
    },
  });
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;
  return { app, url: `http://127.0.0.1:${port}/chat` };
}

const ask = (url: string, content: string, key = AUTH.userApiKey) =>
  fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(key && { authorization: `Bearer ${key}` }) },
    body: JSON.stringify({ messages: [{ role: 'user', content }] }),
  });

describe('with the simulated agent (the default FakeModel)', () => {
  let app: NestExpressApplication;
  let url: string;
  beforeAll(async () => ({ app, url } = await startApp()));
  afterAll(() => app.close());

  it('needs an API key', async () => {
    expect((await ask(url, 'Biarritz', '')).status).toBe(401);
  });

  it('answers with numbers from the tool, marked as simulated, request after request', async () => {
    const surfing = rankActivities(WEEK).find((a) => a.activity === 'SURFING')!;
    const best = [...surfing.days].sort(
      (a, b) => a.rank - b.rank || a.date.localeCompare(b.date),
    )[0]!;

    for (const question of ['Best surf day in Biarritz?', 'Biarritz']) {
      const response = await ask(url, question);
      const body = (await response.json()) as Record<string, unknown>;

      expect(response.status).toBe(200);
      expect(body).toMatchObject({
        simulated: true,
        model: 'fake/simulated-agent',
        toolCalls: [{ name: 'get_activity_rankings', input: { city: 'Biarritz' } }],
      });
      expect(body.reply).toContain(`surfing: best on ${best.date} (score ${best.score})`);
    }
  });

  it("passes a tool's error to the model, which explains it", async () => {
    const body = (await (await ask(url, 'Atlantis')).json()) as { reply: string };
    expect(body.reply).toBe('I could not get the rankings: No location found for "Atlantis".');
  });

  it.each([
    ['a last message that is not the user', [{ role: 'assistant', content: 'Hi' }]],
    ['more than 10 messages', Array.from({ length: 11 }, () => ({ role: 'user', content: 'x' }))],
    ['an empty message', [{ role: 'user', content: '   ' }]],
  ])('rejects %s with 400', async (_, messages) => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${AUTH.userApiKey}` },
      body: JSON.stringify({ messages }),
    });
    expect(response.status).toBe(400);
  });
});

describe('agent limits, with scripted models', () => {
  /** Runs one question against an app whose model gives these answers. */
  async function chatWith(answers: FakeAnswer[] | ((call: never) => FakeAnswer)) {
    const model = new FakeModel(answers as FakeAnswer[]);
    const { app, url } = await startApp(model);
    try {
      const response = await ask(url, 'Biarritz');
      return {
        model,
        status: response.status,
        body: (await response.json()) as Record<string, unknown>,
      };
    } finally {
      await app.close();
    }
  }

  it('offers the model only the two read-only tools, never the admin one', async () => {
    const { model, status } = await chatWith(['Hello.']);
    expect(status).toBe(200);
    expect(model.lastCall!.tools.sort()).toEqual(['get_activity_rankings', 'get_best_days']);
  });

  it('does not run a tool it did not offer, even when the model asks for it', async () => {
    const { model, status, body } = await chatWith([
      { toolCalls: [{ name: 'get_cache_stats' }] },
      'Done.',
    ]);
    expect(getStats).not.toHaveBeenCalled();
    // The model is told the call failed, and carries on.
    expect(model.calls).toHaveLength(2);
    expect(status).toBe(200);
    expect(body.reply).toBe('Done.');
  });

  it('stops a model that keeps asking for tools after 5 steps', async () => {
    const { model, body } = await chatWith(() => ({
      toolCalls: [{ name: 'get_best_days', input: { city: 'Biarritz', activity: 'SURFING' } }],
    }));
    expect(model.calls).toHaveLength(5);
    expect(body.reply).toBe('I could not finish the answer within the allowed number of steps.');
  });

  it('answers 429 when a request spends its token budget', async () => {
    const { status, body } = await chatWith([
      {
        toolCalls: [{ name: 'get_activity_rankings', input: { city: 'Biarritz' } }],
        usage: { inputTokens: 15_000, outputTokens: 10_000 },
      },
      'Never reached.',
    ]);
    expect(status).toBe(429);
    expect(body.message).toMatch(/token budget/);
  });

  it('answers 503 when the model provider fails', async () => {
    const { status, body } = await chatWith([providerError(400, { message: 'bad request' })]);
    expect(status).toBe(503);
    expect(body.message).toBe('The language model is unavailable.');
  });
});
