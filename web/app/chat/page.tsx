'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { SendIcon, SparkIcon, ToolIcon } from '../ui';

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

const SUGGESTIONS = ['Best surf day in Biarritz?', 'Best ski day in Zakopane?', 'Lisbon'];

/** `get_activity_rankings({"city":"Biarritz"})` → `get_activity_rankings · Biarritz`. */
function describeCall({ name, input }: { name: string; input: unknown }) {
  const values = input && typeof input === 'object' ? Object.values(input) : [];
  return values.length > 0 ? `${name} · ${values.join(', ')}` : name;
}

/**
 * A plain chat over JSON: the history lives in this page's state (a reload clears it) and is
 * sent whole with every question, so the server keeps no conversation.
 */
export default function ChatPage() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  // Keep the newest message in view.
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, pending]);

  async function send(text: string) {
    text = text.trim();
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

  function submit(event: FormEvent) {
    event.preventDefault();
    void send(input);
  }

  return (
    <main className="page chat-page">
      <section className="hero compact">
        <p className="eyebrow">
          <SparkIcon /> An agent that calls the same tools as the MCP server
        </p>
        <h1>
          Ask the <span className="gradient-text">weather agent</span>
        </h1>
      </section>

      <section className="glass chat-panel">
        <div className="chat-log" aria-live="polite">
          {messages.length === 0 && (
            <div className="chat-empty">
              <div className="orb" aria-hidden="true" />
              <p>Ask about a city — the agent looks up the real rankings before it answers.</p>
              <div className="chips">
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    className="chip"
                    onClick={() => void send(suggestion)}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((message, i) => (
            <div key={i} className={`bubble-row ${message.role}`}>
              {message.role === 'assistant' && (
                <span className="avatar" aria-hidden="true">
                  <SparkIcon />
                </span>
              )}
              <div className={`bubble ${message.role}`}>
                {message.role === 'assistant' && (
                  <div className="bubble-meta">
                    {message.simulated ? (
                      <span className="tag simulated">Simulated · FakeModel, no LLM</span>
                    ) : (
                      <span className="tag">{message.model}</span>
                    )}
                    {message.toolCalls?.map((call, j) => (
                      <span key={j} className="tag tool">
                        <ToolIcon /> {describeCall(call)}
                      </span>
                    ))}
                  </div>
                )}
                <div className="bubble-text">{message.content}</div>
              </div>
            </div>
          ))}

          {pending && (
            <div className="bubble-row assistant">
              <span className="avatar" aria-hidden="true">
                <SparkIcon />
              </span>
              <div className="bubble assistant typing" aria-label="Thinking">
                <span />
                <span />
                <span />
              </div>
            </div>
          )}
          {error && <p className="chat-error">{error}</p>}
          <div ref={end} />
        </div>

        <form onSubmit={submit} className="composer">
          <input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Ask about a city…"
            aria-label="Message"
            maxLength={2000}
            disabled={pending}
          />
          <button type="submit" aria-label="Send" disabled={pending || input.trim() === ''}>
            <SendIcon />
          </button>
        </form>
      </section>
    </main>
  );
}
