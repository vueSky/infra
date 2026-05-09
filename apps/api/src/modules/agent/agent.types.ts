export interface ToolParameter {
  type: string;
  description: string;
  enum?: string[];
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, ToolParameter>;
    required?: string[];
  };
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolResult {
  toolCallId: string;
  name: string;
  content: string;
  isError?: boolean;
  approvalRequired?: boolean;
  approvalId?: string;
}

export interface AgentTool {
  definition: ToolDefinition;
  requiresSideEffectsApproval?: boolean | ((args: Record<string, unknown>) => boolean);
  execute(
    args: Record<string, unknown>,
    context: ToolContext,
  ): Promise<string>;
}

export interface ToolContext {
  userId: string;
  workspaceId: string;
  allowSideEffects: boolean;
}

export interface AgentEvent {
  type: 'tool_call' | 'tool_result' | 'approval_required' | 'delta' | 'done' | 'error';
  data: unknown;
}
