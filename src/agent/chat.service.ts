import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AiBudgetExceededError, AiModelError, AiService } from '@nestjs/ai';
import type { Caller } from '../auth/roles';
import { AI_CONFIG } from '../tokens';
import type { AiConfig } from './models';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatReply {
  reply: string;
  /** True when FakeModel answered: a scripted reply, not a language model's. */
  simulated: boolean;
  model: string;
  toolCalls: { name: string; input: unknown }[];
  totalTokens: number;
}

/** Only read-only tools: no admin tool, nothing that writes, whatever the caller's role. */
const AGENT_TOOLS = ['get_activity_rankings', 'get_best_days'];

const INSTRUCTIONS = [
  'You help people choose when to ski, surf or go sightseeing, from weather-based rankings.',
  'Always call a tool for scores and ranks; never estimate, compute or invent them.',
  'Quote dates, scores and ranks exactly as the tools return them.',
  'If data is stale, or an activity is unavailable, say so and give its reason.',
  "Reply in the user's language, briefly.",
].join(' ');

/**
 * Our own agent (pattern 2): the loop runs here, and the tools are in-process method calls to
 * the same methods MCP serves, never a round trip through MCP. Each request is independent: the
 * conversation so far comes with it, and nothing is kept on the server.
 */
@Injectable()
export class ChatService {
  constructor(
    @Inject(AiService) private readonly ai: AiService,
    @Inject(AI_CONFIG) private readonly config: AiConfig,
  ) {}

  async reply(messages: ChatMessage[], caller: Caller): Promise<ChatReply> {
    try {
      const result = await this.ai.generateText({
        instructions: INSTRUCTIONS,
        messages,
        tools: AGENT_TOOLS,
        caller: { user: caller },
        maxSteps: 5,
        timeout: '30s',
        budget: { maxTokens: this.config.maxTokens },
      });
      return {
        // Empty when the step limit ran out while the model still wanted tools.
        reply: result.text || 'I could not finish the answer within the allowed number of steps.',
        simulated: result.model.provider === 'fake',
        model: `${result.model.provider}/${result.model.modelId}`,
        toolCalls: result.toolCalls.map((call) => ({ name: call.toolName, input: call.input })),
        totalTokens: result.usage.totalTokens,
      };
    } catch (error) {
      if (error instanceof AiBudgetExceededError) {
        throw new HttpException(
          'This conversation used up its token budget. Start a new one.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      if (error instanceof AiModelError) {
        throw new HttpException(
          'The language model is unavailable.',
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      throw error; // logged by Nest, answered as 500 with no details
    }
  }
}
