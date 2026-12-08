import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Inject,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { ApiKeyGuard } from '../auth/api-key.guard';
import type { Caller } from '../auth/roles';
import { ChatService, type ChatReply } from './chat.service';

/** A short conversation, oldest first, ending with the user's new message. */
const ChatRequest = z
  .object({
    messages: z
      .array(
        z
          .object({
            role: z.enum(['user', 'assistant']),
            content: z.string().trim().min(1).max(2000),
          })
          .strict(),
      )
      .min(1)
      .max(10),
  })
  .strict()
  .refine((body) => body.messages.at(-1)?.role === 'user', {
    message: 'the last message must be from the user',
  });

/** `POST /chat`: JSON in, JSON out. The same API keys as /mcp; the browser goes through Next.js. */
@Controller('chat')
@UseGuards(ApiKeyGuard)
export class ChatController {
  constructor(@Inject(ChatService) private readonly chat: ChatService) {}

  @Post()
  @HttpCode(200)
  reply(@Body() body: unknown, @Req() request: { caller: Caller }): Promise<ChatReply> {
    const parsed = ChatRequest.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues.map((issue) => issue.message).join('; '));
    }
    return this.chat.reply(parsed.data.messages, request.caller);
  }
}
