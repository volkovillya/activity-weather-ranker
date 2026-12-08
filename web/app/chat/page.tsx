'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  /** Assistant messages: what produced the reply. */
  simulated?: boolean;
  model?: string;
  toolCalls?: { name: string; input: unknown }[];
}

interface ChatReply {
  reply: string;
  simulated: boolean;
  model: string;
  toolCalls: { name: string; input: unknown }[];
}

/** The API accepts at most 10 messages, so only the latest ones are sent. */
const HISTORY_LIMIT = 10;

/**
 * A plain chat over JSON: the history lives in this page's state (a reload clears it) and is
 * sent whole with every question, so the server keeps no conversation.
 */
export default function ChatPage() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(event: FormEvent) {
    event.preventDefault();
    const text = input.trim();
    if (!text || pending) return;

    const history = [...messages, { role: 'user' as const, content: text }];
    setMessages(history);
    setInput('');
    setPending(true);
    setError(null);
    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          messages: history.slice(-HISTORY_LIMIT).map(({ role, content }) => ({ role, content })),
        }),
      });
      const body = (await response.json()) as ChatReply & { message?: string };
      if (!response.ok) throw new Error(body.message ?? `The request failed (${response.status}).`);
      setMessages([
        ...history,
        {
          role: 'assistant',
          content: body.reply,
          simulated: body.simulated,
          model: body.model,
          toolCalls: body.toolCalls,
        },
      ]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The request failed.');
    } finally {
      setPending(false);
    }
  }

  return (
    <main>
      <h1>Activity Weather Ranker</h1>
      <p className="note">
        <Link href="/">Rankings</Link> · Chat. Ask, for example, &ldquo;Best surf day in
        Biarritz?&rdquo;
      </p>

      <div className="chat">
        {messages.map((message, i) => (
          <div key={i} className={`message ${message.role}`}>
            {message.role === 'assistant' && (
              <div className="meta">
                {message.simulated ? (
                  <strong className="simulated">Simulated (FakeModel, no LLM)</strong>
                ) : (
                  <span>Model: {message.model}</span>
                )}
                {message.toolCalls?.map((call, j) => (
                  <code key={j} className="tool">
                    {call.name}({JSON.stringify(call.input)})
                  </code>
                ))}
              </div>
            )}
            <div className="text">{message.content}</div>
          </div>
        ))}
        {pending && <p className="note">Thinking…</p>}
        {error && <p className="problem">{error}</p>}
      </div>

      <form onSubmit={(event) => void send(event)} className="search">
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Ask about a city"
          aria-label="Message"
          maxLength={2000}
          disabled={pending}
        />
        <button type="submit" disabled={pending || input.trim() === ''}>
          Send
        </button>
      </form>
    </main>
  );
}
