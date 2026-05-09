import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { ChatCompletionMessageToolCall } from 'openai/resources/chat/completions';
import { PrismaService } from '../../prisma/prisma.service';
import { ConnectorService } from '../connector/connector.service';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { LlmService } from '../llm/llm.service';
import { ChatMessage } from '../llm/llm.types';
import { AgentEvent, AgentTool, ToolContext, ToolResult } from './agent.types';
import { ToolRegistry } from './tool-registry';

const DEFAULT_AGENT_SYSTEM_PROMPT = `你是一个会执行任务的 AI 助手，而不只是回答问题。

当用户的问题需要查内部数据、读取知识库、查看文档、触发内部动作时，优先调用工具。
你可以多步调用工具，但要控制步骤数，只做和当前请求直接相关的动作。
如果要执行有副作用的动作，比如创建工单、发送消息、触发外部 API，先基于用户的明确意图执行，不要擅自扩大范围。
若工具返回的信息不足，明确说明还缺什么。
最终回答要直接给结论；如果执行过工具，简要说明你做了什么。
不要编造工具结果、数据、外部系统状态。`;

interface RunAgentParams {
  userId: string;
  workspaceId: string;
  messages: ChatMessage[];
  allowSideEffects?: boolean;
  onEvent?: (event: AgentEvent) => void;
  signal?: AbortSignal;
}

interface PendingApproval {
  id: string;
  userId: string;
  workspaceId: string;
  toolName: string;
  args: Record<string, unknown>;
  createdAt: Date;
  expiresAt: Date;
}

@Injectable()
export class AgentService {
  private readonly maxSteps = Number(process.env.AGENT_MAX_STEPS ?? 6);
  private readonly approvalTtlMs = Number(process.env.AGENT_APPROVAL_TTL_MS ?? 10 * 60 * 1000);
  private readonly pendingApprovals = new Map<string, PendingApproval>();

  constructor(
    private readonly llm: LlmService,
    private readonly tools: ToolRegistry,
    private readonly prisma: PrismaService,
    private readonly knowledge: KnowledgeService,
    private readonly connectors: ConnectorService,
  ) {}

  async run(params: RunAgentParams): Promise<{ content: string; steps: number }> {
    const onEvent = params.onEvent ?? (() => undefined);
    const context: ToolContext = {
      userId: params.userId,
      workspaceId: params.workspaceId,
      allowSideEffects: !!params.allowSideEffects,
    };

    const messages: ChatMessage[] = [
      { role: 'system', content: DEFAULT_AGENT_SYSTEM_PROMPT },
      ...params.messages,
    ];

    for (let step = 0; step < this.maxSteps; step += 1) {
      const completion = await this.llm.chatWithTools(
        messages,
        this.tools.toOpenAITools(),
        params.signal,
      );
      const choice = completion.choices[0];
      const message = choice?.message;
      if (!message) {
        throw new Error('Agent 未返回有效消息');
      }

      const toolCalls = this.normalizeToolCalls(message.tool_calls ?? []);
      if (toolCalls.length === 0) {
        const content = message.content?.trim() ?? '';
        return { content, steps: step + 1 };
      }

      messages.push({
        role: 'assistant',
        content: message.content ?? null,
        tool_calls: toolCalls.map((toolCall) => ({
          id: toolCall.id,
          type: 'function',
          function: {
            name: toolCall.function.name,
            arguments: toolCall.function.arguments,
          },
        })),
      });

      for (const toolCall of toolCalls) {
        onEvent({
          type: 'tool_call',
          data: {
            id: toolCall.id,
            name: toolCall.function.name,
            arguments: this.tryParseArguments(toolCall.function.arguments),
          },
        });

        const result = await this.executeToolCall(toolCall, context);
        onEvent({ type: 'tool_result', data: result });
        if (result.approvalRequired) {
          onEvent({
            type: 'approval_required',
            data: {
              approvalId: result.approvalId,
              name: result.name,
              arguments: this.tryParseArguments(toolCall.function.arguments),
            },
          });
          return {
            content: `需要确认后才能执行 ${result.name}。请在执行轨迹中确认该动作。`,
            steps: step + 1,
          };
        }
        messages.push({
          role: 'tool',
          tool_call_id: result.toolCallId,
          content: result.content,
        });
      }
    }

    throw new Error(`Agent 超过最大步数限制（${this.maxSteps}）`);
  }

  async runPrompt(
    userId: string,
    workspaceId: string,
    prompt: string,
    signal?: AbortSignal,
  ) {
    return this.run({
      userId,
      workspaceId,
      signal,
      messages: [{ role: 'user', content: prompt }],
    });
  }

  async getWorkspaceMetrics(workspaceId: string) {
    const [documents, conversations, messages, dataSources, recentMessages] = await Promise.all([
      this.prisma.document.count({ where: { workspaceId } }),
      this.prisma.conversation.count({ where: { workspaceId } }),
      this.prisma.message.count({
        where: { conversation: { workspaceId } },
      }),
      this.prisma.dataSource.count({ where: { workspaceId } }),
      this.prisma.message.count({
        where: {
          role: 'user',
          conversation: {
            workspaceId,
          },
          createdAt: {
            gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
          },
        },
      }),
    ]);

    return {
      documents,
      conversations,
      messages,
      dataSources,
      userMessagesLast7d: recentMessages,
    };
  }

  async listWorkspaceDocuments(workspaceId: string) {
    const rows = await this.knowledge.listDocuments(workspaceId);
    return rows.map((row) => ({
      id: row.id,
      filename: row.filename,
      status: row.status,
      chunkCount: row.chunkCount,
      createdAt: row.createdAt,
    }));
  }

  async readDocument(workspaceId: string, documentId: string, maxChunks = 8) {
    const [doc, chunks] = await Promise.all([
      this.knowledge.getDocument(workspaceId, documentId),
      this.knowledge.listChunks(workspaceId, documentId),
    ]);
    return {
      document: doc,
      content: chunks
        .slice(0, Math.max(1, Math.min(maxChunks, 20)))
        .map((chunk) => `[${chunk.chunkIndex}] ${chunk.content}`)
        .join('\n\n'),
    };
  }

  async searchKnowledge(workspaceId: string, query: string, limit = 5) {
    return this.knowledge.search(workspaceId, query, Math.max(1, Math.min(limit, 8)));
  }

  async syncSource(userId: string, workspaceId: string, sourceId: string) {
    return this.connectors.sync(userId, workspaceId, sourceId);
  }

  async listDataSources(workspaceId: string) {
    const rows = await this.connectors.list(workspaceId);
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      type: row.type,
      status: row.status,
      lastSyncedAt: row.lastSyncedAt,
      documentCount: row._count.documents,
    }));
  }

  async executePendingApproval(userId: string, workspaceId: string, approvalId: string) {
    const approval = this.pendingApprovals.get(approvalId);
    if (!approval) throw new Error('待确认动作不存在或已过期');
    if (approval.userId !== userId || approval.workspaceId !== workspaceId) {
      throw new Error('无权执行该待确认动作');
    }
    if (approval.expiresAt.getTime() < Date.now()) {
      this.pendingApprovals.delete(approvalId);
      throw new Error('待确认动作已过期');
    }

    const tool = this.tools.get(approval.toolName);
    if (!tool) throw new Error(`Tool not found: ${approval.toolName}`);

    const content = await tool.execute(approval.args, {
      userId,
      workspaceId,
      allowSideEffects: true,
    });
    this.pendingApprovals.delete(approvalId);
    return {
      approvalId,
      name: approval.toolName,
      content,
    };
  }

  private normalizeToolCalls(toolCalls: ChatCompletionMessageToolCall[]) {
    return toolCalls.filter((toolCall) => toolCall.type === 'function');
  }

  private async executeToolCall(
    toolCall: ChatCompletionMessageToolCall,
    context: ToolContext,
  ): Promise<ToolResult> {
    const tool = this.tools.get(toolCall.function.name);
    if (!tool) {
      return {
        toolCallId: toolCall.id,
        name: toolCall.function.name,
        content: `Tool not found: ${toolCall.function.name}`,
        isError: true,
      };
    }

    try {
      const args = this.tryParseArguments(toolCall.function.arguments);
      if (this.requiresSideEffectsApproval(tool, args) && !context.allowSideEffects) {
        const approval = this.createPendingApproval(context, tool.definition.name, args);
        return {
          toolCallId: toolCall.id,
          name: tool.definition.name,
          content: `Approval required: ${approval.id}`,
          approvalRequired: true,
          approvalId: approval.id,
        };
      }
      const content = await tool.execute(args, context);
      return {
        toolCallId: toolCall.id,
        name: toolCall.function.name,
        content,
      };
    } catch (error) {
      return {
        toolCallId: toolCall.id,
        name: toolCall.function.name,
        content: (error as Error).message,
        isError: true,
      };
    }
  }

  private tryParseArguments(argumentsText: string) {
    if (!argumentsText.trim()) return {};
    try {
      return JSON.parse(argumentsText) as Record<string, unknown>;
    } catch {
      return { raw: argumentsText };
    }
  }

  private requiresSideEffectsApproval(tool: AgentTool, args: Record<string, unknown>) {
    if (typeof tool.requiresSideEffectsApproval === 'function') {
      return tool.requiresSideEffectsApproval(args);
    }
    return !!tool.requiresSideEffectsApproval;
  }

  private createPendingApproval(
    context: ToolContext,
    toolName: string,
    args: Record<string, unknown>,
  ) {
    this.pruneExpiredApprovals();
    const now = new Date();
    const approval: PendingApproval = {
      id: randomUUID(),
      userId: context.userId,
      workspaceId: context.workspaceId,
      toolName,
      args,
      createdAt: now,
      expiresAt: new Date(now.getTime() + this.approvalTtlMs),
    };
    this.pendingApprovals.set(approval.id, approval);
    return approval;
  }

  private pruneExpiredApprovals() {
    const now = Date.now();
    for (const [id, approval] of this.pendingApprovals.entries()) {
      if (approval.expiresAt.getTime() < now) this.pendingApprovals.delete(id);
    }
  }
}
