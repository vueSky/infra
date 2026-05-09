import { Injectable, Logger } from '@nestjs/common';
import OpenAI from 'openai';
import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import { ChatChunk, ChatMessage, LlmProvider } from './llm.types';

@Injectable()
export class OpenAIProvider implements LlmProvider {
  readonly name = 'openai';
  private readonly logger = new Logger(OpenAIProvider.name);
  private readonly client: OpenAI;

  constructor() {
    this.client = new OpenAI({
      apiKey: process.env.LLM_API_KEY ?? '',
      baseURL: process.env.LLM_BASE_URL || undefined,
    });
  }

  async *chatStream(input: { messages: ChatMessage[]; model?: string }): AsyncGenerator<ChatChunk> {
    const model = input.model ?? process.env.LLM_CHAT_MODEL ?? 'gpt-4o-mini';
    const stream = await this.client.chat.completions.create({
      model,
      messages: input.messages as ChatCompletionMessageParam[],
      stream: true,
      stream_options: { include_usage: true },
    });

    for await (const part of stream) {
      const delta = part.choices?.[0]?.delta?.content ?? '';
      const finished = part.choices?.[0]?.finish_reason != null;
      const usage = part.usage
        ? {
            promptTokens: part.usage.prompt_tokens ?? 0,
            completionTokens: part.usage.completion_tokens ?? 0,
            totalTokens: part.usage.total_tokens ?? 0,
          }
        : undefined;
      if (delta || finished || usage) yield { delta, finished, usage };
    }
  }

  async embed(input: { texts: string[]; model?: string }): Promise<number[][]> {
    const model = input.model ?? process.env.LLM_EMBEDDING_MODEL ?? 'text-embedding-3-small';
    const res = await this.client.embeddings.create({ model, input: input.texts });
    return res.data.map((d) => d.embedding as number[]);
  }
}
