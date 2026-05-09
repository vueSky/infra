import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class UsageService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(workspaceId: string) {
    const rows = await this.prisma.usageLog.groupBy({
      by: ['scenario'],
      where: { workspaceId },
      _sum: { totalTokens: true, costUsd: true },
    });
    return rows.map((row) => ({
      scenario: row.scenario,
      tokens: row._sum.totalTokens ?? 0,
      cost: row._sum.costUsd ?? 0,
    }));
  }
}
