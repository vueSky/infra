import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { LlmService } from '../llm/llm.service';
import { toVectorLiteral } from './chunker';
import { IngestJobData, KNOWLEDGE_INGEST_QUEUE } from './knowledge.constants';

/**
 * 知识库异步入库 Worker：embed → 写 chunks → 记 usage → 标记 ready/failed。
 * 与 HTTP 路径解耦，使大文件不阻塞上传请求。
 */
@Processor(KNOWLEDGE_INGEST_QUEUE)
export class KnowledgeProcessor extends WorkerHost {
  private readonly logger = new Logger(KnowledgeProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly llm: LlmService,
  ) {
    super();
  }

  async process(job: Job<IngestJobData>) {
    const { documentId, userId, workspaceId, chunks } = job.data;
    this.logger.log(`Ingest start doc=${documentId} ws=${workspaceId} chunks=${chunks.length}`);

    await this.prisma.document.update({
      where: { id: documentId },
      data: { status: 'processing', error: null },
    });

    try {
      const embeddings = await this.llm.embed(chunks);
      for (let i = 0; i < chunks.length; i += 1) {
        const vector = toVectorLiteral(embeddings[i]);
        await this.prisma.$executeRawUnsafe(
          `INSERT INTO document_chunks (id, "userId", "workspaceId", "documentId", "chunkIndex", content, embedding)
           VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7::vector)`,
          randomUUID(),
          userId,
          workspaceId,
          documentId,
          i,
          chunks[i],
          vector,
        );
      }

      const tokens = chunks.reduce((sum, chunk) => sum + this.llm.estimateTokens(chunk), 0);
      await this.prisma.usageLog.create({
        data: {
          userId,
          workspaceId,
          scenario: 'embedding',
          provider: this.llm.embeddingProvider,
          model: this.llm.embeddingModel,
          promptTokens: tokens,
          totalTokens: tokens,
          costUsd: this.llm.estimateCostUsd(tokens, 'embedding'),
        },
      });

      await this.prisma.document.update({
        where: { id: documentId },
        data: { status: 'ready' },
      });
      this.logger.log(`Ingest done doc=${documentId}`);
    } catch (e) {
      const message = (e as Error).message;
      await this.prisma.document.update({
        where: { id: documentId },
        data: { status: 'failed', error: message },
      });
      this.logger.error(`Ingest failed doc=${documentId}: ${message}`);
      throw e; // 让 BullMQ 记录失败 + 触发可选重试
    }
  }
}
