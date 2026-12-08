import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { POST } from './route';

const body = JSON.stringify({ messages: [{ role: 'user', content: 'Biarritz' }] });
const request = () => new Request('http://localhost:3000/api/chat', { method: 'POST', body });

afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.CHAT_API_KEY;
});

describe('POST /api/chat', () => {
  it('forwards the conversation with the server-side key and passes the answer back', async () => {
    process.env.CHAT_API_KEY = 'k'.repeat(32);
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{"reply":"Hi"}', { status: 200 }));

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ reply: 'Hi' });
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect((url as URL).href).toBe('http://127.0.0.1:4000/chat');
    expect(init?.body).toBe(body);
    expect((init?.headers as Record<string, string>).authorization).toBe(
      `Bearer ${'k'.repeat(32)}`,
    );
  });

  it("keeps the API's status and message (e.g. 429)", async () => {
    process.env.CHAT_API_KEY = 'k'.repeat(32);
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{"message":"budget"}', { status: 429 }));

    const response = await POST(request());

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ message: 'budget' });
  });

  it('answers 502 when the API cannot be reached, and 500 without a key', async () => {
    process.env.CHAT_API_KEY = 'k'.repeat(32);
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    expect((await POST(request())).status).toBe(502);

    delete process.env.CHAT_API_KEY;
    expect((await POST(request())).status).toBe(500);
  });
});
