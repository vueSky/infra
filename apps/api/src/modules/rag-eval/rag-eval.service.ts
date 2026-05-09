import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { KnowledgeService, Citation } from '../knowledge/knowledge.service';
import { RunEvalDto, UpsertEvalCaseDto, UpsertEvalSetDto } from './dto';

@Injectable()
export class RagEvalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly knowledge: KnowledgeService,
  ) {}

  listSets(workspaceId: string) {
    return this.prisma.ragEvalSet.findMany({
      where: { workspaceId },
      orderBy: { updatedAt: 'desc' },
      include: {
        _count: { select: { cases: true, runs: true } },
        runs: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { id: true, status: true, recall: true, total: true, hitCount: true, createdAt: true },
        },
      },
    });
  }

  createSet(userId: string, workspaceId: string, dto: UpsertEvalSetDto) {
    return this.prisma.ragEvalSet.create({
      data: {
        ownerId: userId,
        workspaceId,
        name: dto.name.trim(),
        description: dto.description?.trim() ?? '',
      },
    });
  }

  async updateSet(workspaceId: string, id: string, dto: UpsertEvalSetDto) {
    await this.assertSet(workspaceId, id);
    return this.prisma.ragEvalSet.update({
      where: { id },
      data: {
        name: dto.name.trim(),
        description: dto.description?.trim() ?? '',
      },
    });
  }

  async removeSet(workspaceId: string, id: string) {
    await this.assertSet(workspaceId, id);
    await this.prisma.ragEvalSet.delete({ where: { id } });
  }

  async detail(workspaceId: string, id: string) {
    await this.assertSet(workspaceId, id);
    return this.prisma.ragEvalSet.findUnique({
      where: { id },
      include: {
        cases: { orderBy: { createdAt: 'asc' } },
        runs: {
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: {
            id: true,
            status: true,
            topK: true,
            total: true,
            hitCount: true,
            recall: true,
            error: true,
            createdAt: true,
            completedAt: true,
          },
        },
      },
    });
  }

  async createCase(workspaceId: string, evalSetId: string, dto: UpsertEvalCaseDto) {
    await this.assertSet(workspaceId, evalSetId);
    return this.prisma.ragEvalCase.create({
      data: {
        evalSetId,
        question: dto.question.trim(),
        expectedAnswer: dto.expectedAnswer?.trim() ?? '',
        expectedSource: dto.expectedSource?.trim() ?? '',
        expectedContentSubstring: dto.expectedContentSubstring?.trim() ?? '',
      },
    });
  }

  async updateCase(workspaceId: string, evalSetId: string, caseId: string, dto: UpsertEvalCaseDto) {
    await this.assertCase(workspaceId, evalSetId, caseId);
    return this.prisma.ragEvalCase.update({
      where: { id: caseId },
      data: {
        question: dto.question.trim(),
        expectedAnswer: dto.expectedAnswer?.trim() ?? '',
        expectedSource: dto.expectedSource?.trim() ?? '',
        expectedContentSubstring: dto.expectedContentSubstring?.trim() ?? '',
      },
    });
  }

  async removeCase(workspaceId: string, evalSetId: string, caseId: string) {
    await this.assertCase(workspaceId, evalSetId, caseId);
    await this.prisma.ragEvalCase.delete({ where: { id: caseId } });
  }

  async run(userId: string, workspaceId: string, evalSetId: string, dto: RunEvalDto) {
    const evalSet = await this.prisma.ragEvalSet.findFirst({
      where: { id: evalSetId, workspaceId },
      include: { cases: { orderBy: { createdAt: 'asc' } } },
    });
    if (!evalSet) throw new NotFoundException('评测集不存在');
    if (evalSet.cases.length === 0) throw new BadRequestException('评测集没有样本');

    const topK = dto.topK ?? 5;
    const run = await this.prisma.ragEvalRun.create({
      data: {
        userId,
        workspaceId,
        evalSetId,
        topK,
        total: evalSet.cases.length,
      },
    });

    try {
      let hitCount = 0;
      for (const item of evalSet.cases) {
        const retrieved = await this.knowledge.search(workspaceId, item.question, topK);
        const hit = this.isHit(item, retrieved);
        if (hit) hitCount += 1;
        await this.prisma.ragEvalResult.create({
          data: {
            runId: run.id,
            caseId: item.id,
            hit,
            topScore: retrieved[0]?.score ?? 0,
            matchedSource: retrieved[0]?.filename ?? '',
            retrieved: retrieved.map((r) => ({
              chunkId: r.chunkId,
              documentId: r.documentId,
              filename: r.filename,
              score: r.score,
              content: r.content.slice(0, 600),
            })),
          },
        });
      }

      return this.prisma.ragEvalRun.update({
        where: { id: run.id },
        data: {
          status: 'completed',
          hitCount,
          recall: hitCount / evalSet.cases.length,
          completedAt: new Date(),
        },
      });
    } catch (e) {
      await this.prisma.ragEvalRun.update({
        where: { id: run.id },
        data: { status: 'failed', error: (e as Error).message, completedAt: new Date() },
      });
      throw e;
    }
  }

  async runDetail(workspaceId: string, runId: string) {
    const run = await this.prisma.ragEvalRun.findFirst({
      where: { id: runId, workspaceId },
      include: {
        evalSet: { select: { id: true, name: true } },
        results: {
          orderBy: { createdAt: 'asc' },
          include: { case: true },
        },
      },
    });
    if (!run) throw new NotFoundException('评测运行不存在');
    return run;
  }

  private isHit(item: { expectedSource: string; expectedContentSubstring: string }, retrieved: Citation[]) {
    const expectedSource = item.expectedSource.trim().toLowerCase();
    const expectedContent = item.expectedContentSubstring.trim().toLowerCase();
    if (!expectedSource && !expectedContent) return false;
    return retrieved.some((r) => {
      const sourceOk = expectedSource ? r.filename.toLowerCase().includes(expectedSource) : true;
      const contentOk = expectedContent ? r.content.toLowerCase().includes(expectedContent) : true;
      return sourceOk && contentOk;
    });
  }

  private async assertSet(workspaceId: string, id: string) {
    const set = await this.prisma.ragEvalSet.findFirst({ where: { id, workspaceId } });
    if (!set) throw new NotFoundException('评测集不存在');
    return set;
  }

  private async assertCase(workspaceId: string, evalSetId: string, caseId: string) {
    await this.assertSet(workspaceId, evalSetId);
    const item = await this.prisma.ragEvalCase.findFirst({ where: { id: caseId, evalSetId } });
    if (!item) throw new NotFoundException('评测样本不存在');
    return item;
  }
}
