import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AgentService } from '../agent/agent.service';
import { BillingService } from '../billing/billing.service';
import { AgentEvent } from '../agent/agent.types';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { LlmService } from '../llm/llm.service';
import { ChatMessage } from '../llm/llm.types';
import { PromptService } from '../prompt/prompt.service';

const DEFAULT_TITLE = '新对话';
const SNIPPET_BEFORE = 30;
const SNIPPET_AFTER = 60;

/**
 * 取关键词上下文片段：在 lowercased content 里找位置，回溯 30 字 + 后接 60 字；
 * 边缘加省略号。前端再做高亮。
 */
function buildSnippet(content: string, lowerNeedle: string): string {
  const lowerContent = content.toLowerCase();
  const idx = lowerContent.indexOf(lowerNeedle);
  if (idx < 0) return content.slice(0, SNIPPET_BEFORE + SNIPPET_AFTER);
  const start = Math.max(0, idx - SNIPPET_BEFORE);
  const end = Math.min(content.length, idx + lowerNeedle.length + SNIPPET_AFTER);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < content.length ? '…' : '';
  return `${prefix}${content.slice(start, end)}${suffix}`;
}
const DEFAULT_SYSTEM_PROMPT =
  '你是一个严谨的 AI 应用助手。回答要直接、准确。若提供了知识库上下文，优先基于上下文回答；上下文不足时说明不足。支持 Markdown 排版（标题、列表、代码块、表格等）。\n\n当引用知识库上下文时，必须在引用的句子末尾用 [1]、[2] 等标记标注来源编号（编号对应知识库上下文中的 [1]、[2]...）。同一句话可标注多个来源如 [1][3]。不要编造来源编号。';

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingService,
    private readonly llm: LlmService,
    private readonly knowledge: KnowledgeService,
    private readonly prompts: PromptService,
    private readonly agent: AgentService,
  ) {}

  listConversations(userId: string, workspaceId: string) {
    return this.prisma.conversation.findMany({
      where: { userId, workspaceId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async listMessages(userId: string, conversationId: string) {
    await this.assertConversation(userId, conversationId);
    return this.prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'asc' },
    });
  }

  /**
   * 在当前 workspace 内搜索：会话标题 + 消息内容。
   * 仅返回当前用户自己的会话，保持隐私。
   * 返回最多 limit 条命中（消息或仅标题命中均统一格式）。
   */
  async searchMessages(userId: string, workspaceId: string, q: string, limit = 30) {
    const trimmed = q.trim();
    if (!trimmed) return [];
    // ILIKE 转义：% _ \ → 加反斜杠
    const escaped = trimmed.replace(/[\\%_]/g, (c) => `\\${c}`);
    const pattern = `%${escaped}%`;

    const rows = await this.prisma.$queryRawUnsafe<
      Array<{
        message_id: string | null;
        message_role: string | null;
        message_content: string | null;
        message_created_at: Date | null;
        conversation_id: string;
        conversation_title: string;
        conversation_created_at: Date;
        match_source: 'title' | 'message';
      }>
    >(
      `SELECT message_id, message_role, message_content, message_created_at,
              conversation_id, conversation_title, conversation_created_at, match_source
       FROM (
         SELECT m.id AS message_id, m.role AS message_role, m.content AS message_content,
                m."createdAt" AS message_created_at,
                c.id AS conversation_id, c.title AS conversation_title,
                c."createdAt" AS conversation_created_at,
                'message'::text AS match_source,
                m."createdAt" AS sort_at
         FROM messages m
         JOIN conversations c ON c.id = m."conversationId"
         WHERE c."userId" = $1::uuid
           AND c."workspaceId" = $2::uuid
           AND m.content ILIKE $3 ESCAPE '\\'
         UNION ALL
         SELECT NULL::uuid, NULL::text, NULL::text, NULL::timestamp,
                c.id, c.title, c."createdAt",
                'title'::text,
                c."createdAt"
         FROM conversations c
         WHERE c."userId" = $1::uuid
           AND c."workspaceId" = $2::uuid
           AND c.title ILIKE $3 ESCAPE '\\'
           AND NOT EXISTS (
             SELECT 1 FROM messages m2
             WHERE m2."conversationId" = c.id AND m2.content ILIKE $3 ESCAPE '\\'
           )
       ) hits
       ORDER BY sort_at DESC
       LIMIT $4`,
      userId,
      workspaceId,
      pattern,
      limit,
    );

    const lower = trimmed.toLowerCase();
    return rows.map((r) => ({
      conversationId: r.conversation_id,
      conversationTitle: r.conversation_title,
      messageId: r.message_id,
      role: r.message_role as 'user' | 'assistant' | null,
      snippet: r.message_content ? buildSnippet(r.message_content, lower) : null,
      matchSource: r.match_source,
      matchedAt: r.message_created_at ?? r.conversation_created_at,
    }));
  }

  async removeConversation(userId: string, conversationId: string) {
    const conversation = await this.assertConversation(userId, conversationId);
    await this.prisma.conversation.delete({ where: { id: conversation.id } });
  }

  async prepare(
    userId: string,
    workspaceId: string,
    conversationId: string | undefined,
    content: string,
    useRag?: boolean,
    regenerate?: boolean,
    promptTemplateId?: string,
  ) {
    const estimatedTokens = this.llm.estimateTokens(content || '继续');
    await this.billing.ensureWithinQuota(workspaceId, 'tokens', estimatedTokens, { estimatedTokens });

    let conversation;
    if (regenerate) {
      if (!conversationId) {
        throw new BadRequestException('regenerate 需要提供 conversationId');
      }
      conversation = await this.assertConversation(userId, conversationId);
      // 删除最后一条 assistant 消息（如果有），保留 user 消息复用
      const lastAssistant = await this.prisma.message.findFirst({
        where: { conversationId: conversation.id, role: 'assistant' },
        orderBy: { createdAt: 'desc' },
      });
      if (lastAssistant) {
        await this.prisma.message.delete({ where: { id: lastAssistant.id } });
      }
    } else if (conversationId) {
      conversation = await this.assertConversation(userId, conversationId);
      await this.prisma.message.create({
        data: { conversationId: conversation.id, role: 'user', content },
      });
    } else {
      // 新建会话：若指定了模板，把模板的 systemPrompt 复制到 conversation
      let systemPromptOverride: string | null = null;
      if (promptTemplateId) {
        const tpl = await this.prompts.getInWorkspace(workspaceId, promptTemplateId);
        systemPromptOverride = tpl.systemPrompt;
      }
      conversation = await this.prisma.conversation.create({
        data: {
          userId,
          workspaceId,
          title: content.slice(0, 40) || DEFAULT_TITLE,
          systemPromptOverride,
        },
      });
      await this.prisma.message.create({
        data: { conversationId: conversation.id, role: 'user', content },
      });
    }

    const history = await this.prisma.message.findMany({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: 'asc' },
      take: 12,
    });

    // 用于 RAG 检索的查询：取最后一条 user 消息，避免 regenerate 模式下用空 content
    const lastUserContent =
      [...history].reverse().find((m) => m.role === 'user')?.content ?? content;
    // RAG 检索范围：会话所属的 workspace（保证语义一致，不受当前 ws 切换影响）
    const citations = useRag
      ? await this.knowledge.search(conversation.workspaceId, lastUserContent)
      : [];
    const context = citations
      .map((item, index) => `[${index + 1}] ${item.filename}\n${item.content}`)
      .join('\n\n');

    const messages: ChatMessage[] = [
      {
        role: 'system',
        content: conversation.systemPromptOverride || DEFAULT_SYSTEM_PROMPT,
      },
    ];
    if (context) {
      messages.push({ role: 'system', content: `知识库上下文：\n${context}` });
    }
    messages.push(
      ...history.map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
      })),
    );

    return { conversationId: conversation.id, citations, messages };
  }

  stream(messages: ChatMessage[], signal?: AbortSignal) {
    return this.llm.streamChat(messages, signal);
  }

  runAgent(
    userId: string,
    workspaceId: string,
    messages: ChatMessage[],
    onEvent?: (event: AgentEvent) => void,
    signal?: AbortSignal,
  ) {
    return this.agent.run({
      userId,
      workspaceId,
      messages,
      onEvent,
      signal,
    });
  }

  async finish(userId: string, conversationId: string, userContent: string, assistantContent: string) {
    return this.finishWithScenario(userId, conversationId, userContent, assistantContent, 'chat');
  }

  async finishAgent(
    userId: string,
    conversationId: string,
    userContent: string,
    assistantContent: string,
  ) {
    return this.finishWithScenario(userId, conversationId, userContent, assistantContent, 'agent');
  }

  private async finishWithScenario(
    userId: string,
    conversationId: string,
    userContent: string,
    assistantContent: string,
    scenario: 'chat' | 'agent',
  ) {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { workspaceId: true },
    });
    if (!conversation) throw new NotFoundException('会话不存在');

    await this.prisma.message.create({
      data: { conversationId, role: 'assistant', content: assistantContent },
    });
    const promptTokens = this.llm.estimateTokens(userContent);
    const completionTokens = this.llm.estimateTokens(assistantContent);
    await this.prisma.usageLog.create({
      data: {
        userId,
        workspaceId: conversation.workspaceId,
        scenario,
        provider: this.llm.provider,
        model: this.llm.chatModel,
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
        costUsd: this.llm.estimateCostUsd(promptTokens + completionTokens, 'chat'),
      },
    });

    // 第一轮对话完成后，若标题仍为默认/截取值，异步生成更精炼的标题
    void this.maybeAutoTitle(conversationId, userContent, assistantContent);
  }

  /**
   * 仅在以下情况触发自动标题：
   *  - 当前 conversation 恰好只有 1 user + 1 assistant
   *  - 标题为默认值或与 userContent 前 40 字相等（说明从未自定义）
   * 失败静默吞掉，不阻塞主流程。
   */
  private async maybeAutoTitle(conversationId: string, userContent: string, assistantContent: string) {
    try {
      const conv = await this.prisma.conversation.findUnique({ where: { id: conversationId } });
      if (!conv) return;
      const looksLikeDefault =
        conv.title === DEFAULT_TITLE ||
        conv.title === userContent.slice(0, 40) ||
        conv.title.trim() === '';
      if (!looksLikeDefault) return;

      const count = await this.prisma.message.count({ where: { conversationId } });
      if (count !== 2) return;

      const title = await this.generateTitle(userContent, assistantContent);
      if (!title) return;
      await this.prisma.conversation.update({
        where: { id: conversationId },
        data: { title },
      });
    } catch (e) {
      this.logger.warn(`auto title failed: ${(e as Error).message}`);
    }
  }

  private async generateTitle(userContent: string, assistantContent: string): Promise<string | null> {
    const prompt: ChatMessage[] = [
      {
        role: 'system',
        content:
          '你是会话标题生成器。基于一轮用户提问与助手回答，生成一个 6-12 字的中文标题，概括会话主题。只输出标题文本本身，不要引号、不要标点结尾、不要前缀。',
      },
      {
        role: 'user',
        content: `提问：${userContent}\n回答：${assistantContent.slice(0, 600)}`,
      },
    ];
    let title = '';
    for await (const delta of this.llm.streamChat(prompt)) {
      title += delta;
      if (title.length > 40) break; // 安全截断
    }
    title = title.trim().replace(/^["'「『《]|["'」』》]$|[。！？.!?]$/g, '').trim();
    if (!title) return null;
    return title.slice(0, 24);
  }

  private async assertConversation(userId: string, id: string) {
    const conversation = await this.prisma.conversation.findFirst({ where: { id, userId } });
    if (!conversation) throw new NotFoundException('会话不存在');
    return conversation;
  }
}
