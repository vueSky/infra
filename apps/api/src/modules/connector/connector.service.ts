import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from '../../prisma/prisma.service';
import { BillingService } from '../billing/billing.service';
import { WorkspaceRole } from '../workspace/workspace.service';
import { CONNECTOR_SYNC_QUEUE, SyncJobData } from './connector.constants';

@Injectable()
export class ConnectorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingService,
    @InjectQueue(CONNECTOR_SYNC_QUEUE) private readonly syncQueue: Queue<SyncJobData>,
  ) {}

  list(workspaceId: string) {
    return this.prisma.dataSource.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      include: {
        owner: { select: { id: true, email: true, nickname: true } },
        _count: { select: { documents: true } },
      },
    });
  }

  async create(
    userId: string,
    workspaceId: string,
    input: {
      name: string;
      type: 'url' | 'github';
      config: Record<string, unknown>;
      syncIntervalMinutes?: number;
    },
  ) {
    await this.billing.ensureWithinQuota(workspaceId, 'dataSources');
    const source = await this.prisma.dataSource.create({
      data: {
        ownerId: userId,
        workspaceId,
        name: input.name.trim(),
        type: input.type,
        config: input.config as any,
        syncIntervalMinutes: input.syncIntervalMinutes ?? 0,
      },
    });
    await this.scheduleSync(source.id, userId, workspaceId, source.syncIntervalMinutes);
    return source;
  }

  async update(
    userId: string,
    workspaceId: string,
    role: WorkspaceRole,
    id: string,
    input: {
      name: string;
      type: 'url' | 'github';
      config: Record<string, unknown>;
      syncIntervalMinutes?: number;
    },
  ) {
    const ds = await this.prisma.dataSource.findFirst({ where: { id, workspaceId } });
    if (!ds) throw new NotFoundException('数据源不存在');
    if (role !== 'owner' && ds.ownerId !== userId) {
      throw new ForbiddenException('仅创建者或 workspace owner 可修改');
    }
    const source = await this.prisma.dataSource.update({
      where: { id },
      data: {
        name: input.name.trim(),
        type: input.type,
        config: input.config as any,
        syncIntervalMinutes: input.syncIntervalMinutes ?? 0,
      },
    });
    await this.scheduleSync(id, userId, workspaceId, source.syncIntervalMinutes);
    return source;
  }

  async remove(userId: string, workspaceId: string, role: WorkspaceRole, id: string) {
    const ds = await this.prisma.dataSource.findFirst({ where: { id, workspaceId } });
    if (!ds) throw new NotFoundException('数据源不存在');
    if (role !== 'owner' && ds.ownerId !== userId) {
      throw new ForbiddenException('仅创建者或 workspace owner 可删除');
    }
    await this.removeSchedule(id);
    await this.prisma.dataSource.delete({ where: { id } });
  }

  /** 触发同步：标记 syncing + 入队 */
  async sync(userId: string, workspaceId: string, id: string) {
    const ds = await this.prisma.dataSource.findFirst({ where: { id, workspaceId } });
    if (!ds) throw new NotFoundException('数据源不存在');
    if (ds.status === 'syncing') return ds; // 幂等
    await this.prisma.dataSource.update({
      where: { id },
      data: { status: 'syncing', lastError: null },
    });
    await this.syncQueue.add('sync', { sourceId: id, workspaceId, userId, trigger: 'manual' });
    return this.prisma.dataSource.findUnique({ where: { id } });
  }

  syncRuns(workspaceId: string, id: string) {
    return this.prisma.dataSourceSyncRun.findMany({
      where: { workspaceId, sourceId: id },
      orderBy: { startedAt: 'desc' },
      take: 20,
      include: { user: { select: { email: true, nickname: true } } },
    });
  }

  async bootstrapSchedules() {
    const sources = await this.prisma.dataSource.findMany({
      where: { syncIntervalMinutes: { gt: 0 } },
      select: { id: true, ownerId: true, workspaceId: true, syncIntervalMinutes: true },
    });
    await Promise.all(
      sources.map((source) =>
        this.scheduleSync(source.id, source.ownerId, source.workspaceId, source.syncIntervalMinutes),
      ),
    );
  }

  private async scheduleSync(
    sourceId: string,
    userId: string,
    workspaceId: string,
    intervalMinutes: number,
  ) {
    await this.removeSchedule(sourceId);
    if (intervalMinutes <= 0) return;
    await this.syncQueue.add(
      'sync',
      { sourceId, workspaceId, userId, trigger: 'scheduled' },
      {
        jobId: this.scheduleJobId(sourceId),
        repeat: { every: intervalMinutes * 60 * 1000 },
      },
    );
  }

  private async removeSchedule(sourceId: string) {
    const repeatables = await this.syncQueue.getRepeatableJobs();
    await Promise.all(
      repeatables
        .filter((job) => job.id === this.scheduleJobId(sourceId))
        .map((job) => this.syncQueue.removeRepeatableByKey(job.key)),
    );
  }

  private scheduleJobId(sourceId: string) {
    return `source:${sourceId}:scheduled`;
  }
}
