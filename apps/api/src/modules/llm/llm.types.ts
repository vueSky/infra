export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
  tool_call_id?: string;
}

export interface ChatChunk {
  delta: string;
  finished: boolean;
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
}

export interface LlmProvider {
  readonly name: string;
  chatStream(input: { messages: ChatMessage[]; model?: string }): AsyncGenerator<ChatChunk>;
  embed(input: { texts: string[]; model?: string }): Promise<number[][]>;
}
