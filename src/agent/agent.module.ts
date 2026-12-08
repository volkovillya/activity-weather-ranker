import { Module } from '@nestjs/common';
import { AiModule } from '@nestjs/ai';
import type { LanguageModel } from 'ai';
import { CHAT_MODEL } from '../tokens';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';

/**
 * The chat agent. `@nestjs/ai` finds the `@AgentFunction()` methods of the application's
 * providers (WeatherTools) and offers the ones a call lists to the model as tools.
 */
@Module({
  imports: [
    AiModule.forRootAsync({
      inject: [CHAT_MODEL],
      useFactory: (model: LanguageModel) => ({ models: { default: model } }),
    }),
  ],
  controllers: [ChatController],
  providers: [ChatService],
})
export class AgentModule {}
