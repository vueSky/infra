import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { createHash } from 'crypto';
import pdf from 'pdf-parse';
import { PrismaService } from '../../prisma/prisma.service';
import { BillingService } from '../billing/billing.service';
import { LlmService } from '../llm/llm.service';
import { chunkText, toVectorLiteral } from './chunker';
import { IngestJobData, KNOWLEDGE_INGEST_QUEUE } from './knowledge.constants';

export interface Citation {
  chunkId: string;
  documentId: string;
  filename: string;
  score: number;
  content: string;
  vectorScore?: number;
  textScore?: number;
}

export interface ChunkRow {
  id: string;
  chunkIndex: number;
  content: string;
  charCount: number;
}

export interface ChunkSearchHit {
  chunkId: string;
  chunkIndex: number;
  filename: string;
  content: string;
  score: number;
  vectorScore?: number;
  bm25Score?: number;
  rrfScore?: number;
  rerankScore?: number;
}

export type RetrievalMode = 'vector' | 'bm25' | 'hybrid';

@Injectable()
export class KnowledgeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingService,
    private readonly llm: LlmService,
    @InjectQueue(KNOWLEDGE_INGEST_QUEUE) private readonly ingestQueue: Queue<IngestJobData>,
  ) {}

  /** 列出 workspace 下的所有文档（含上传者信息） */
  listDocuments(workspaceId: string) {
    return this.prisma.document.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        filename: true,
        chunkCount: true,
        status: true,
        error: true,
        createdAt: true,
        userId: true,
        user: { select: { email: true, nickname: true } },
      },
    });
  }

  /**
   * 手动上传入口：解析文件后调用 ingestText。
   */
  async ingest(userId: string, workspaceId: string, file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('请选择文件');
    const text = await this.extractText(file);
    return this.ingestText({
      userId,
      workspaceId,
      filename: file.originalname,
      text,
    });
  }

  /**
   * 通用入库入口：基于已抽出的纯文本创建/更新 Document 并入队。
   * 当提供 sourceId+sourceUri 时启用 dedup：
   *   - fingerprint 一致 → 跳过（直接返回现有 document）
   *   - fingerprint 不同 → 清旧 chunks，复用 documentId，状态重置为 pending
   *   - 不存在 → 创建新 document
   */
  async ingestText(params: {
    userId: string;
    workspaceId: string;
    filename: string;
    text: string;
    sourceId?: string | null;
    sourceUri?: string | null;
  }) {
    const text = params.text;
    if (!text.trim()) throw new BadRequestException('文档内容为空或无法解析');

    const chunks = chunkText(text, 1200, 160);
    if (chunks.length === 0) throw new BadRequestException('文档分片为空');
    await this.billing.ensureWithinQuota(params.workspaceId, 'documents');
    const estimatedTokens = chunks.reduce((sum, chunk) => sum + this.llm.estimateTokens(chunk), 0);
    await this.billing.ensureWithinQuota(params.workspaceId, 'tokens', estimatedTokens, {
      estimatedTokens,
    });

    const fingerprint = createHash('sha256').update(text).digest('hex');

    let document = null as any;
    if (params.sourceId && params.sourceUri) {
      const existing = await this.prisma.document.findFirst({
        where: {
          workspaceId: params.workspaceId,
          sourceId: params.sourceId,
          sourceUri: params.sourceUri,
        },
      });
      if (existing) {
        if (existing.fingerprint === fingerprint) {
          return existing; // 内容未变，跳过 re-embed
        }
        await this.prisma.documentChunk.deleteMany({ where: { documentId: existing.id } });
        document = await this.prisma.document.update({
          where: { id: existing.id },
          data: {
            filename: params.filename,
            chunkCount: chunks.length,
            status: 'pending',
            error: null,
            fingerprint,
          },
        });
      }
    }

    if (!document) {
      document = await this.prisma.document.create({
        data: {
          userId: params.userId,
          workspaceId: params.workspaceId,
          sourceId: params.sourceId ?? null,
          sourceUri: params.sourceUri ?? null,
          fingerprint,
          filename: params.filename,
          status: 'pending',
          chunkCount: chunks.length,
        },
      });
    }

    await this.ingestQueue.add('ingest', {
      documentId: document.id,
      userId: params.userId,
      workspaceId: params.workspaceId,
      chunks,
    });
    return document;
  }

  /** 给 ConnectorSyncProcessor 直接消费 buffer */
  async extractTextFromBuffer(filename: string, buffer: Buffer, contentType: string): Promise<string> {
    const lower = filename.toLowerCase();
    if (contentType.includes('pdf') || lower.endsWith('.pdf')) {
      const parsed = await pdf(buffer);
      return parsed.text;
    }
    return buffer.toString('utf8');
  }

  /**
   * 删除文档：当前 workspace 内，并且：
   *  - workspace owner 可删任意文档
   *  - 普通成员仅能删自己上传的
   */
  async remove(userId: string, workspaceId: string, role: 'owner' | 'member', id: string) {
    const doc = await this.prisma.document.findFirst({ where: { id, workspaceId } });
    if (!doc) throw new NotFoundException('文档不存在');
    if (role !== 'owner' && doc.userId !== userId) {
      throw new ForbiddenException('仅 owner 或上传者可删除');
    }
    await this.prisma.document.delete({ where: { id } });
  }

  async getDocument(workspaceId: string, id: string) {
    const doc = await this.prisma.document.findFirst({
      where: { id, workspaceId },
      select: {
        id: true,
        filename: true,
        chunkCount: true,
        status: true,
        error: true,
        createdAt: true,
        userId: true,
        user: { select: { email: true, nickname: true } },
      },
    });
    if (!doc) throw new NotFoundException('文档不存在');
    return doc;
  }

  async listChunks(workspaceId: string, documentId: string): Promise<ChunkRow[]> {
    await this.getDocument(workspaceId, documentId);
    const rows = await this.prisma.documentChunk.findMany({
      where: { workspaceId, documentId },
      orderBy: { chunkIndex: 'asc' },
      select: { id: true, chunkIndex: true, content: true },
    });
    return rows.map((r) => ({
      id: r.id,
      chunkIndex: r.chunkIndex,
      content: r.content,
      charCount: r.content.length,
    }));
  }

  /** RAG 检索：在指定 workspace 范围内 */
  async search(workspaceId: string, query: string, limit = 5): Promise<Citation[]> {
    const queryVariants = this.buildQueryVariants(query);
    const vectorLimit = Math.max(limit * 4, Number(process.env.RAG_VECTOR_CANDIDATES ?? 24));
    const textLimit = Math.max(limit * 3, Number(process.env.RAG_TEXT_CANDIDATES ?? 18));
    const [embedding] = await this.llm.embed([queryVariants[0]]);
    const vector = toVectorLiteral(embedding);

    const vectorRows = await this.prisma.$queryRawUnsafe<Citation[]>(
      `SELECT c.id AS "chunkId",
              c."documentId" AS "documentId",
              d.filename,
              1 - (c.embedding <=> $1::vector) AS "vectorScore",
              0::float AS "textScore",
              1 - (c.embedding <=> $1::vector) AS score,
              c.content
       FROM document_chunks c
       JOIN documents d ON d.id = c."documentId"
       WHERE c."workspaceId" = $2::uuid
       ORDER BY c.embedding <=> $1::vector
       LIMIT $3`,
      vector,
      workspaceId,
      vectorLimit,
    );

    const textRows = await this.keywordSearch(workspaceId, queryVariants, textLimit);
    return this.rankAndDiversify([...vectorRows, ...textRows], limit);
  }

  /**
   * 调优用检索：限定到单个文档，并校验文档属于当前 workspace。
   */
  async searchInDocument(
    workspaceId: string,
    documentId: string,
    query: string,
    topK = 5,
    minScore = 0,
  ): Promise<ChunkSearchHit[]> {
    await this.getDocument(workspaceId, documentId);
    const [embedding] = await this.llm.embed([query]);
    const vector = toVectorLiteral(embedding);
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{
        id: string;
        chunkindex: number;
        filename: string;
        content: string;
        score: number;
      }>
    >(
      `SELECT c.id,
              c."chunkIndex" AS chunkindex,
              d.filename,
              c.content,
              1 - (c.embedding <=> $1::vector) AS score
       FROM document_chunks c
       JOIN documents d ON d.id = c."documentId"
       WHERE c."workspaceId" = $2::uuid AND c."documentId" = $3::uuid
       ORDER BY c.embedding <=> $1::vector
       LIMIT $4`,
      vector,
      workspaceId,
      documentId,
      topK,
    );
    return rows
      .map((r) => ({
        chunkId: r.id,
        chunkIndex: Number(r.chunkindex),
        filename: r.filename,
        content: r.content,
        score: Number(r.score),
      }))
      .filter((r) => r.score >= minScore);
  }

  private async extractText(file: Express.Multer.File) {
    const name = file.originalname.toLowerCase();
    if (name.endsWith('.pdf')) {
      const parsed = await pdf(file.buffer);
      return parsed.text;
    }
    if (name.endsWith('.txt') || name.endsWith('.md')) {
      return file.buffer.toString('utf8');
    }
    throw new BadRequestException('仅支持 .txt / .md / .pdf');
  }

  private buildQueryVariants(query: string) {
    const normalized = query.replace(/\s+/g, ' ').trim();
    const terms = Array.from(
      new Set(
        normalized
          .split(/[\s,，。！？!?;；:："'“”‘’()[\]{}<>《》/\\|]+/)
          .map((term) => term.trim())
          .filter((term) => term.length >= 2),
      ),
    ).slice(0, 8);
    return [normalized, ...terms].filter(Boolean);
  }

  private async keywordSearch(workspaceId: string, variants: string[], limit: number): Promise<Citation[]> {
    if (variants.length === 0) return [];
    // 先走 BM25（GIN 索引上的 ts_rank）—— 精度比 ILIKE 高一档；中文 simple 分词不友好时（命中=0）再回退 ILIKE 兜底
    const bm25 = await this.bm25Search(workspaceId, variants[0], limit);
    if (bm25.length > 0) return bm25;
    return this.ilikeSearch(workspaceId, variants, limit);
  }

  private async bm25Search(workspaceId: string, query: string, limit: number): Promise<Citation[]> {
    if (!query.trim()) return [];
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{
        chunkid: string;
        documentid: string;
        filename: string;
        content: string;
        score: number;
      }>
    >(
      `SELECT c.id AS chunkid,
              c."documentId" AS documentid,
              d.filename,
              c.content,
              ts_rank(c.content_tsv, websearch_to_tsquery('simple', $1)) AS score
       FROM document_chunks c
       JOIN documents d ON d.id = c."documentId"
       WHERE c."workspaceId" = $2::uuid
         AND c.content_tsv @@ websearch_to_tsquery('simple', $1)
       ORDER BY score DESC
       LIMIT $3`,
      query,
      workspaceId,
      limit,
    );
    return rows.map((r) => ({
      chunkId: r.chunkid,
      documentId: r.documentid,
      filename: r.filename,
      content: r.content,
      score: Number(r.score),
      vectorScore: 0,
      textScore: Number(r.score),
    }));
  }

  private async ilikeSearch(workspaceId: string, variants: string[], limit: number): Promise<Citation[]> {
    const rows = await this.prisma.documentChunk.findMany({
      where: {
        workspaceId,
        OR: variants.map((term) => ({
          content: { contains: term, mode: 'insensitive' as const },
        })),
      },
      include: { document: { select: { filename: true } } },
      take: limit,
      orderBy: { chunkIndex: 'asc' },
    });

    return rows.map((row) => {
      const textScore = this.keywordScore(row.content, variants);
      return {
        chunkId: row.id,
        documentId: row.documentId,
        filename: row.document.filename,
        content: row.content,
        score: textScore,
        vectorScore: 0,
        textScore,
      };
    });
  }

  private keywordScore(content: string, variants: string[]) {
    const lower = content.toLowerCase();
    const hits = variants.reduce((sum, term) => {
      const normalized = term.toLowerCase();
      if (!normalized) return sum;
      return sum + (lower.includes(normalized) ? 1 : 0);
    }, 0);
    return Math.min(1, hits / Math.max(1, Math.min(variants.length, 5)));
  }

  private rankAndDiversify(candidates: Citation[], limit: number) {
    const merged = new Map<string, Citation>();
    for (const item of candidates) {
      const existing = merged.get(item.chunkId);
      if (!existing) {
        merged.set(item.chunkId, item);
        continue;
      }
      const vectorScore = Math.max(existing.vectorScore ?? 0, item.vectorScore ?? 0);
      const textScore = Math.max(existing.textScore ?? 0, item.textScore ?? 0);
      merged.set(item.chunkId, {
        ...existing,
        vectorScore,
        textScore,
        score: this.fusedScore(vectorScore, textScore),
      });
    }

    const sorted = Array.from(merged.values())
      .map((item) => ({
        ...item,
        score: this.fusedScore(item.vectorScore ?? item.score, item.textScore ?? 0),
      }))
      .sort((a, b) => b.score - a.score);

    const selected: Citation[] = [];
    const maxPerDocument = Math.max(1, Number(process.env.RAG_MAX_CHUNKS_PER_DOCUMENT ?? 3));
    const perDocument = new Map<string, number>();
    for (const item of sorted) {
      const count = perDocument.get(item.documentId) ?? 0;
      if (count >= maxPerDocument && selected.length < limit - 1) continue;
      selected.push(item);
      perDocument.set(item.documentId, count + 1);
      if (selected.length >= limit) break;
    }
    return selected;
  }

  private fusedScore(vectorScore: number, textScore: number) {
    return 0.75 * vectorScore + 0.25 * textScore;
  }
}
