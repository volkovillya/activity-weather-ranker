/**
 * The chat page's backend (a BFF): the browser posts here, and this server-side route forwards
 * the conversation to the API's POST /chat with the API key. The key (CHAT_API_KEY, no
 * NEXT_PUBLIC_ prefix) never reaches the browser.
 */
export async function POST(request: Request): Promise<Response> {
  const apiUrl = process.env.API_URL ?? 'http://127.0.0.1:4000';
  const key = process.env.CHAT_API_KEY;
  if (!key) return error(500, 'The chat is not configured: set CHAT_API_KEY in web/.env.local.');

  let upstream: Response;
  try {
    upstream = await fetch(new URL('/chat', apiUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: await request.text(),
      // A local model can be slow, but a request should not hang forever.
      signal: AbortSignal.timeout(60_000),
      cache: 'no-store',
    });
  } catch {
    return error(502, 'The API is not reachable. Is it running on port 4000?');
  }

  // Pass the API's answer through: a reply, or its status and fixed-wording message.
  return new Response(await upstream.text(), {
    status: upstream.status,
    headers: { 'content-type': 'application/json' },
  });
}

function error(status: number, message: string): Response {
  return Response.json({ message }, { status });
}
