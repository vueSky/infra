import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from './prisma.service';

/**
 * 启动时确保 pgvector 扩展、document_chunks.embedding 列类型与维度、ivfflat 索引就位。
 * Prisma schema 不声明 vector 列，由此处 raw SQL 维护，便于按 LLM_EMBEDDING_DIM 精确控制维度。
 */
@Injectable()
export class PrismaBootstrap implements OnModuleInit {
  private readonly logger = new Logger(PrismaBootstrap.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    const dim = Number(process.env.LLM_EMBEDDING_DIM ?? 1536);
    const targetType = `vector(${dim})`;
    try {
      await this.prisma.$executeRawUnsafe('CREATE EXTENSION IF NOT EXISTS vector');

      // 用 pg_attribute + format_type 一次拿到当前列类型（含维度），如 "vector(1536)" 或 ""
      const rows = await this.prisma.$queryRawUnsafe<Array<{ coltype: string | null }>>(
        `SELECT format_type(a.atttypid, a.atttypmod) AS coltype
         FROM pg_attribute a
         JOIN pg_class c ON c.oid = a.attrelid
         WHERE c.relname = 'document_chunks' AND a.attname = 'embedding' AND NOT a.attisdropped`,
      );
      const current = rows[0]?.coltype ?? null;

      if (!current) {
        await this.prisma.$executeRawUnsafe(
          `ALTER TABLE document_chunks ADD COLUMN embedding ${targetType}`,
        );
        this.logger.log(`Added document_chunks.embedding ${targetType}`);
      } else if (current !== targetType) {
        // 维度漂移：尝试 ALTER；若现有数据维度与目标不同会失败，此时直接 NULL 化重建
        const [{ count }] = await this.prisma.$queryRawUnsafe<Array<{ count: bigint }>>(
          'SELECT COUNT(*)::bigint AS count FROM document_chunks',
        );
        if (Number(count) === 0) {
          await this.prisma.$executeRawUnsafe(
            `ALTER TABLE document_chunks ALTER COLUMN embedding TYPE ${targetType} USING NULL`,
          );
          // 索引也得重建（旧索引绑在旧维度上）
          await this.prisma.$executeRawUnsafe(
            `DROP INDEX IF EXISTS document_chunks_embedding_idx`,
          );
          this.logger.log(`Reshaped empty document_chunks.embedding ${current} → ${targetType}`);
        } else {
          this.logger.warn(
            `Embedding dim drift detected (${current} → ${targetType}) but document_chunks has ${count} rows; skip ALTER. ` +
              `请先清理表后再切换 Embedding 模型，或手动迁移数据。`,
          );
        }
      }

      await this.prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS document_chunks_embedding_idx
         ON document_chunks USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100)`,
      );

      // BM25 全文检索：generated tsvector 列 + GIN 索引
      // 用 'simple' 配置（按空白/标点分词，对中英文均可基础工作）；中文质量一般，
      // 想升级可装 zhparser 扩展后改用 to_tsvector('zh', content)
      await this.ensureGeneratedTsvColumn();
      await this.prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS document_chunks_content_tsv_idx
         ON document_chunks USING GIN(content_tsv)`,
      );
    } catch (e) {
      this.logger.warn(`pgvector bootstrap skipped: ${(e as Error).message}`);
    }
  }

  /**
   * 保证 document_chunks.content_tsv 是 GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED。
   * 如果列已存在但不是 generated（比如 prisma db push 自动加了普通 tsvector 列），
   * 先 DROP 再 ADD，确保表达式索引可用。
   */
  private async ensureGeneratedTsvColumn() {
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{ generation_expression: string | null }>
    >(
      `SELECT generation_expression
       FROM information_schema.columns
       WHERE table_name = 'document_chunks' AND column_name = 'content_tsv'`,
    );
    const isGenerated = !!rows[0]?.generation_expression;
    const exists = rows.length > 0;

    if (exists && !isGenerated) {
      await this.prisma.$executeRawUnsafe(
        'ALTER TABLE document_chunks DROP COLUMN content_tsv',
      );
      this.logger.log('Dropped non-generated content_tsv column');
    }

    if (!exists || !isGenerated) {
      await this.prisma.$executeRawUnsafe(
        `ALTER TABLE document_chunks
         ADD COLUMN content_tsv tsvector
         GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED`,
      );
      this.logger.log('Added generated content_tsv column for BM25 search');
    }
  }
}
