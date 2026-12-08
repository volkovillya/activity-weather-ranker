import { describe, expect, it } from '@jest/globals';
import { buildSchema, parse, validate } from 'graphql';
import { typeDefs } from '../../src/graphql/schema';
import { fetchRankings, RANKINGS_QUERY, type Rankings } from './graphql';

const API_URL = 'http://api.test:4000';

const RANKINGS: Rankings = {
  location: { name: 'Biarritz', country: 'France', admin1: null, timezone: 'Europe/Paris' },
  fetchedAt: '2026-12-08T10:00:00.000Z',
  stale: false,
  activities: [],
};

/** A fetch that records each request and answers with the given status and body. */
function fakeFetch(status: number, body: string) {
  const requests: { url: string; body: string }[] = [];
  const fetchFn = ((input: string | URL | Request, init?: RequestInit) => {
    requests.push({
      url: input instanceof Request ? input.url : input.toString(),
      body: init?.body as string,
    });
    return Promise.resolve(new Response(body, { status }));
  }) as typeof fetch;
  return { fetchFn, requests };
}

describe('fetchRankings', () => {
  it('posts the query for the city to /graphql and returns the rankings', async () => {
    const { fetchFn, requests } = fakeFetch(
      200,
      JSON.stringify({ data: { activityRankings: RANKINGS } }),
    );

    const result = await fetchRankings('Biarritz', { apiUrl: API_URL, fetch: fetchFn });

    expect(result).toEqual({ kind: 'ok', rankings: RANKINGS });
    expect(requests).toEqual([
      {
        url: 'http://api.test:4000/graphql',
        body: JSON.stringify({ query: RANKINGS_QUERY, variables: { city: 'Biarritz' } }),
      },
    ]);
  });

  it('turns an expected API error code into a page state', async () => {
    const { fetchFn } = fakeFetch(
      200,
      JSON.stringify({
        data: null,
        errors: [
          {
            message: 'No location found for "Atlantis"',
            extensions: { code: 'LOCATION_NOT_FOUND' },
          },
        ],
      }),
    );

    const result = await fetchRankings('Atlantis', { apiUrl: API_URL, fetch: fetchFn });

    expect(result).toEqual({ kind: 'not_found', message: 'No location found for "Atlantis"' });
  });

  it('throws on an unexpected error code or a non-JSON answer, for the error page', async () => {
    const internal = fakeFetch(
      200,
      JSON.stringify({ errors: [{ message: 'x', extensions: { code: 'INTERNAL_SERVER_ERROR' } }] }),
    );
    await expect(
      fetchRankings('Biarritz', { apiUrl: API_URL, fetch: internal.fetchFn }),
    ).rejects.toThrow('INTERNAL_SERVER_ERROR');

    const gateway = fakeFetch(502, '<html>Bad gateway</html>');
    await expect(
      fetchRankings('Biarritz', { apiUrl: API_URL, fetch: gateway.fetchFn }),
    ).rejects.toThrow('HTTP 502');
  });

  it('asks only for fields the backend schema has', () => {
    expect(validate(buildSchema(typeDefs), parse(RANKINGS_QUERY))).toEqual([]);
  });
});
