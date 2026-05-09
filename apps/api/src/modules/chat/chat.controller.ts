import { Body, Controller, Delete, Get, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { AuthUser, CurrentUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { Workspace, WorkspaceContext, WorkspaceContextGuard } from '../../common/workspace.guard';
import { BillingService } from '../billing/billing.service';
import { ChatService } from './chat.service';
import { SendMessageDto } from './dto/send-message.dto';

@ApiTags('Chat')
@ApiBearerAuth('access-token')
@ApiHeader({ name: 'X-Workspace-Id', required: true, description: '当前工作区 ID（决定新会话归属与 RAG 检索范围）' })
@Controller('chat')
@UseGuards(JwtAuthGuard, WorkspaceContextGuard)
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly billing: BillingService,
  ) {}

  @ApiOperation({ summary: '当前工作区下的会话列表' })
  @Get('conversations')
  conversations(@CurrentUser() user: AuthUser, @Workspace() ws: WorkspaceContext) {
    return this.chat.listConversations(user.id, ws.id);
  }

  @ApiOperation({
    summary: '搜索消息内容与会话标题',
    description: '在当前工作区内搜索我的会话；返回最多 30 条命中（消息片段 + 命中位置）',
  })
  @Get('search')
  search(
    @CurrentUser() user: AuthUser,
    @Workspace() ws: WorkspaceContext,
    @Query('q') q: string,
  ) {
    return this.chat.searchMessages(user.id, ws.id, q ?? '');
  }

  @ApiOperation({ summary: '会话消息历史' })
  @Get('conversations/:id/messages')
  messages(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.chat.listMessages(user.id, id);
  }

  @ApiOperation({ summary: '删除会话（级联删除消息）' })
  @Delete('conversations/:id')
  async removeConversation(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.chat.removeConversation(user.id, id);
    return undefined;
  }

  @ApiOperation({
    summary: '发送消息（SSE 流式响应）',
    description:
      '响应为 text/event-stream，逐条 `data: {...}\\n\\n`。事件类型：`meta` (含 conversationId/citations) → 多个 `delta` (字符增量) → `done` 或 `error`。',
  })
  @Post('messages')
  async send(
    @CurrentUser() user: AuthUser,
    @Workspace() ws: WorkspaceContext,
    @Body() dto: SendMessageDto,
    @Res() res: Response,
  ) {
    if (dto.useAgent) {
      await this.billing.assertFeatureEnabled(ws.id, 'agent');
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // 显式禁止 nginx/反代缓冲长流
    res.flushHeaders?.();

    const write = (type: string, data: unknown) => {
      res.write(`data: ${JSON.stringify({ type, data })}\n\n`);
    };

    // 心跳：每 15s 写一行 SSE 注释，浏览器 EventSource 自动忽略，但能保活 TCP
    // 防止 nginx / CloudFlare / ALB 等反代默认 60s 无活动断流
    const heartbeat = setInterval(() => {
      if (!res.writableEnded) res.write(`: keepalive ${Date.now()}\n\n`);
    }, 15_000);

    // 客户端中途关闭连接时取消上游 LLM 调用，避免空跑烧 token
    const abortController = new AbortController();
    const onClose = () => abortController.abort();
    res.on('close', onClose);

    let preparedConvId: string | undefined;
    let assistantContent = '';

    try {
      const prepared = await this.chat.prepare(
        user.id,
        ws.id,
        dto.conversationId,
        dto.content,
        dto.useRag,
        dto.regenerate,
        dto.promptTemplateId,
      );
      preparedConvId = prepared.conversationId;
      write('meta', {
        conversationId: prepared.conversationId,
        citations: prepared.citations.map(({ chunkId, documentId, filename, score, content }) => ({
          chunkId,
          documentId,
          filename,
          score,
          content: content.length > 200 ? content.slice(0, 200) + '…' : content,
        })),
      });

      if (dto.useAgent) {
        const result = await this.chat.runAgent(
          user.id,
          ws.id,
          prepared.messages,
          (event) => write(event.type, event.data),
          abortController.signal,
        );
        assistantContent = result.content;
        write('delta', assistantContent);
      } else {
        for await (const delta of this.chat.stream(prepared.messages, abortController.signal)) {
          assistantContent += delta;
          write('delta', delta);
        }
      }
      // 正常完成或客户端断 → 仍然落库，下次刷新可见
      if (dto.useAgent) {
        await this.chat.finishAgent(user.id, prepared.conversationId, dto.content, assistantContent);
      } else {
        await this.chat.finish(user.id, prepared.conversationId, dto.content, assistantContent);
      }
      if (!res.writableEnded) write('done', true);
    } catch (e) {
      // abort（用户 Stop / 客户端关闭）：仍把已生成的部分落库，避免内容丢失
      if (preparedConvId && assistantContent && abortController.signal.aborted) {
        try {
          if (dto.useAgent) {
            await this.chat.finishAgent(user.id, preparedConvId, dto.content, assistantContent);
          } else {
            await this.chat.finish(user.id, preparedConvId, dto.content, assistantContent);
          }
        } catch {
          /* 落库失败兜底吞掉，不掩盖原始错误 */
        }
      }
      if (!res.writableEnded) write('error', (e as Error).message);
    } finally {
      clearInterval(heartbeat);
      res.off('close', onClose);
      if (!res.writableEnded) res.end();
    }
  }
}
