/**
 * 简化的模型定价表（USD per 1K tokens）。
 * 仅用于 MVP 估算，实际成本以 Provider 账单为准。
 */
export interface ModelPrice {
  prompt: number;
  completion: number;
}

const TABLE: Record<string, ModelPrice> = {
  'gpt-4o-mini': { prompt: 0.00015, completion: 0.0006 },
  'gpt-4o': { prompt: 0.005, completion: 0.015 },
  'text-embedding-3-small': { prompt: 0.00002, completion: 0 },
  'text-embedding-3-large': { prompt: 0.00013, completion: 0 },
};

export function estimateCost(model: string, prompt: number, completion: number): number {
  const p = TABLE[model] ?? { prompt: 0, completion: 0 };
  return (prompt / 1000) * p.prompt + (completion / 1000) * p.completion;
}
