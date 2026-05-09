import { Injectable } from '@nestjs/common';
import OpenAI from 'openai';
import type { ChatCompletionMessageParam, ChatCompletionTool } from 'openai/resources/chat/completions';
import { ChatMessage } from './llm.types';

/**
 * LLM 客户端：chat 与 embedding 各自独立的 Provider 配置。
 *
 * 配置优先级（每项独立）：
 *   chat:      CHAT_BASE_URL / CHAT_API_KEY / CHAT_MODEL / CHAT_PROVIDER
 *   embedding: EMBEDDING_BASE_URL / EMBEDDING_API_KEY / EMBEDDING_MODEL / EMBEDDING_PROVIDER
 *
 * 任一项未设则回退到对应的 LLM_* 通用变量（向后兼容）。
 *
 * 注意：embedding 不走 OpenAI SDK，因为 v4 SDK 会对非 text-embedding-3-* 模型剥离 dimensions 字段。
 */
@Injectable()
export class LlmService {
  // ---------- chat ----------
  private readonly chatClient = new OpenAI({
    apiKey: process.env.CHAT_API_KEY || process.env.LLM_API_KEY || 'missing-key',
    baseURL: process.env.CHAT_BASE_URL || process.env.LLM_BASE_URL || undefined,
  });
  readonly chatModel = process.env.CHAT_MODEL || process.env.LLM_CHAT_MODEL || 'glm-4-flash';
  readonly chatProvider =
    process.env.CHAT_PROVIDER || process.env.LLM_PROVIDER || 'openai-compatible';

  // ---------- embedding ----------
  private readonly embeddingBaseUrl = (
    process.env.EMBEDDING_BASE_URL ||
    process.env.LLM_BASE_URL ||
    'https://api.openai.com/v1'
  ).replace(/\/+$/, '');
  private readonly embeddingApiKey =
    process.env.EMBEDDING_API_KEY || process.env.LLM_API_KEY || 'missing-key';
  readonly embeddingModel =
    process.env.EMBEDDING_MODEL || process.env.LLM_EMBEDDING_MODEL || 'embedding-3';
  readonly embeddingProvider =
    process.env.EMBEDDING_PROVIDER || process.env.LLM_PROVIDER || 'openai-compatible';

  /**
   * 向后兼容字段：旧调用方 `llm.provider` 视为 chat 场景的 provider。
   * 新代码推荐显式区分 chatProvider / embeddingProvider。
   */
  get provider() {
    return this.chatProvider;
  }

  async *streamChat(messages: ChatMessage[], signal?: AbortSignal) {
    const stream = await this.chatClient.chat.completions.create(
      {
        model: this.chatModel,
        messages: messages as ChatCompletionMessageParam[],
        stream: true,
      },
      signal ? { signal } : undefined,
    );

    for await (const part of stream) {
      if (signal?.aborted) break;
      const delta = part.choices[0]?.delta?.content;
      if (delta) yield delta;
    }
  }

  async chatWithTools(
    messages: ChatMessage[],
    tools: ChatCompletionTool[],
    signal?: AbortSignal,
  ): Promise<OpenAI.Chat.Completions.ChatCompletion> {
    return this.chatClient.chat.completions.create(
      {
        model: this.chatModel,
        messages: messages as ChatCompletionMessageParam[],
        tools,
      },
      signal ? { signal } : undefined,
    );
  }

  async *streamChatWithTools(messages: ChatMessage[], tools: ChatCompletionTool[], signal?: AbortSignal) {
    const stream = await this.chatClient.chat.completions.create(
      {
        model: this.chatModel,
        messages: messages as ChatCompletionMessageParam[],
        tools: tools.length > 0 ? tools : undefined,
        stream: true,
      },
      signal ? { signal } : undefined,
    );

    for await (const part of stream) {
      if (signal?.aborted) break;
      yield part;
    }
  }

  async embed(texts: string[]) {
    if (texts.length === 0) return [];
    const dim = Number(process.env.LLM_EMBEDDING_DIM ?? 1024);
    const res = await fetch(`${this.embeddingBaseUrl}/embeddings`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.embeddingApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: this.embeddingModel,
        input: texts,
        dimensions: dim,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Embedding ${res.status}: ${text || res.statusText}`);
    }
    const data = (await res.json()) as { data: Array<{ embedding: number[] }> };
    return data.data.map((item) => item.embedding);
  }

  estimateTokens(text: string) {
    return Math.ceil(text.length / 3);
  }

  estimateCostUsd(tokens: number, scenario: 'chat' | 'embedding') {
    const perMillion = scenario === 'embedding' ? 0.05 : 0.5;
    return (tokens / 1_000_000) * perMillion;
  }
}
