import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { PrismaService } from '../../prisma/prisma.service';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { CONNECTOR_SYNC_QUEUE, SyncJobData } from './connector.constants';
import { Connector } from './connector.types';
import { GithubConnector } from './connectors/github.connector';
import { UrlConnector } from './connectors/url.connector';

@Processor(CONNECTOR_SYNC_QUEUE)
export class ConnectorSyncProcessor extends WorkerHost {
  private readonly logger = new Logger(ConnectorSyncProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly knowledge: KnowledgeService,
    private readonly url: UrlConnector,
    private readonly github: GithubConnector,
  ) {
    super();
  }

  private resolveConnector(type: string): Connector {
    switch (type) {
      case 'url':
        return this.url;
      case 'github':
        return this.github;
      default:
        throw new Error(`未知的连接器类型: ${type}`);
    }
  }

  async process(job: Job<SyncJobData>) {
    const { sourceId, workspaceId, userId, trigger = 'manual' } = job.data;
    const ds = await this.prisma.dataSource.findUnique({ where: { id: sourceId } });
    if (!ds) {
      this.logger.warn(`Source ${sourceId} 不存在，丢弃 job`);
      return;
    }

    this.logger.log(`Sync start ${ds.type} ${ds.name} (${sourceId})`);
    let processed = 0;
    let skipped = 0;
    let updated = 0;
    let created = 0;
    let orphanedCount = 0;
    const run = await this.prisma.dataSourceSyncRun.create({
      data: {
        sourceId,
        workspaceId,
        userId,
        trigger,
        status: 'running',
      },
    });
    try {
      const connector = this.resolveConnector(ds.type);
      // 入库前快照已有的 sourceUri 列表，用于在循环结束后清理"源端已删除"的文档
      const existing = await this.prisma.document.findMany({
        where: { workspaceId, sourceId },
        select: { id: true, sourceUri: true, fingerprint: true },
      });
      const seenUris = new Set<string>();

      for await (const doc of connector.fetch(ds.config as any)) {
        seenUris.add(doc.sourceUri);
        const text = await this.knowledge.extractTextFromBuffer(doc.filename, doc.buffer, doc.contentType);
        if (!text.trim()) {
          skipped += 1;
          continue;
        }
        const before = existing.find((e) => e.sourceUri === doc.sourceUri);
        const result = await this.knowledge.ingestText({
          userId,
          workspaceId,
          filename: doc.filename,
          text,
          sourceId,
          sourceUri: doc.sourceUri,
        });
        processed += 1;
        if (!before) created += 1;
        else if (before.fingerprint !== result.fingerprint) updated += 1;
        else skipped += 1;
      }

      // 源端已删除的文档：本地一并清掉
      const orphaned = existing.filter((e) => e.sourceUri && !seenUris.has(e.sourceUri));
      if (orphaned.length) {
        await this.prisma.document.deleteMany({
          where: { id: { in: orphaned.map((o) => o.id) } },
        });
      }
      orphanedCount = orphaned.length;

      await this.prisma.dataSource.update({
        where: { id: sourceId },
        data: { status: 'idle', lastError: null, lastSyncedAt: new Date() },
      });
      await this.prisma.dataSourceSyncRun.update({
        where: { id: run.id },
        data: {
          status: 'completed',
          processed,
          created,
          updated,
          skipped,
          orphaned: orphanedCount,
          finishedAt: new Date(),
        },
      });
      this.logger.log(
        `Sync done ${ds.name}: processed=${processed} created=${created} updated=${updated} skipped=${skipped} orphaned=${orphanedCount}`,
      );
    } catch (e) {
      const message = (e as Error).message;
      await this.prisma.dataSource.update({
        where: { id: sourceId },
        data: { status: 'failed', lastError: message, lastSyncedAt: new Date() },
      });
      await this.prisma.dataSourceSyncRun.update({
        where: { id: run.id },
        data: {
          status: 'failed',
          processed,
          created,
          updated,
          skipped,
          orphaned: orphanedCount,
          error: message,
          finishedAt: new Date(),
        },
      });
      this.logger.error(`Sync failed ${ds.name}: ${message}`);
      throw e;
    }
  }
}
