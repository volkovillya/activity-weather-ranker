import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { FakeModel, type FakeAnswer, type FakeModelCall } from '@nestjs/ai/testing';
import type { LanguageModel } from 'ai';
import type { Config } from '../config';

export type AiConfig = Config['ai'];

/**
 * The chat agent's language model, from configuration. No model id is hard-coded: Ollama runs
 * whatever AI_MODEL names. `fake` needs no LLM at all (the default, and what tests use).
 */
export function createChatModel(ai: AiConfig): LanguageModel {
  if (ai.provider === 'ollama') {
    // Ollama's OpenAI-compatible endpoint, through the official AI SDK provider. It needs no key.
    return createOpenAICompatible({ name: 'ollama', baseURL: ai.ollamaBaseUrl })(ai.model!);
  }
  const model: FakeModel = new FakeModel(
    (call) => {
      // FakeModel records every call; keep only the last few, as this one serves a dev server.
      if (model.calls.length > 50) model.calls.splice(0, model.calls.length - 50);
      return simulatedAgent(call);
    },
    { provider: 'fake', modelId: 'simulated-agent' },
  );
  return model;
}

/**
 * A scripted stand-in for an LLM, so the chat works without one: each request is handled on its
 * own (a function of the call, not a list of answers that runs out). First it calls
 * get_activity_rankings for the city in the last message; then it summarizes what the tool
 * returned. It never computes a score: every number comes from the tool.
 */
export function simulatedAgent(call: FakeModelCall): FakeAnswer {
  const [result] = call.toolResults;
  if (!result) {
    return {
      toolCalls: [
        { name: 'get_activity_rankings', input: { city: cityFrom(call.lastUserMessage) } },
      ],
    };
  }
  return summarize(unwrap(result.output));
}

/** "Best surf day in Biarritz?" → "Biarritz"; a bare city name is used as it is. */
function cityFrom(message = ''): string {
  const text = message.trim().replace(/[?!.]+$/, '');
  return /\bin\s+(.+)$/i.exec(text)?.[1]?.trim() ?? text;
}

/** A tool result as the model reads it: `{ type: 'json' | 'text' | 'error-text' | ..., value }`. */
function unwrap(output: unknown): unknown {
  if (output && typeof output === 'object' && 'value' in output) return output.value;
  return output;
}

interface Rankings {
  location: { name: string; country: string | null };
  activities: {
    activity: string;
    available: boolean;
    unavailableReason: string | null;
    days: { date: string; score: number; rank: number }[];
  }[];
}

function summarize(output: unknown): string {
  if (!output || typeof output !== 'object' || !('activities' in output)) {
    return `I could not get the rankings: ${typeof output === 'string' ? output : 'the tool failed'}.`;
  }
  const { location, activities } = output as Rankings;
  const lines = activities.map(({ activity, available, unavailableReason, days }) => {
    const label = activity.toLowerCase().replaceAll('_', ' ');
    if (!available) return `- ${label}: not available (${unavailableReason}).`;
    const best = [...days].sort((a, b) => a.rank - b.rank || a.date.localeCompare(b.date))[0]!;
    return `- ${label}: best on ${best.date} (score ${best.score}).`;
  });
  const place = [location.name, location.country].filter(Boolean).join(', ');
  return [`Best days in ${place} this week:`, ...lines].join('\n');
}
