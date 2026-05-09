import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { BillingService } from '../billing/billing.service';

export type WorkspaceRole = 'owner' | 'member';

export interface WorkspaceWithRole {
  id: string;
  name: string;
  ownerId: string;
  role: WorkspaceRole;
  memberCount: number;
  createdAt: Date;
}

@Injectable()
export class WorkspaceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingService,
  ) {}

  /**
   * 列出我可见的所有 workspace（含我在其中的角色）。
   */
  async listMine(userId: string): Promise<WorkspaceWithRole[]> {
    const memberships = await this.prisma.workspaceMember.findMany({
      where: { userId },
      include: {
        workspace: {
          include: { _count: { select: { members: true } } },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    return memberships.map((m) => ({
      id: m.workspace.id,
      name: m.workspace.name,
      ownerId: m.workspace.ownerId,
      role: m.role as WorkspaceRole,
      memberCount: m.workspace._count.members,
      createdAt: m.workspace.createdAt,
    }));
  }

  /** 创建 workspace 并把自己设为 owner */
  async create(userId: string, name: string) {
    const ws = await this.prisma.$transaction(async (tx) => {
      const ws = await tx.workspace.create({ data: { name, ownerId: userId } });
      await tx.workspaceMember.create({
        data: { workspaceId: ws.id, userId, role: 'owner' },
      });
      return ws;
    });
    await this.billing.ensureWorkspaceSubscription(ws.id);
    return ws;
  }

  /** 校验用户是 workspace 成员，返回角色 */
  async assertMember(userId: string, workspaceId: string): Promise<WorkspaceRole> {
    const member = await this.prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
    });
    if (!member) throw new ForbiddenException('无权访问该工作区');
    return member.role as WorkspaceRole;
  }

  /** 仅 owner 才能调用的操作 */
  async assertOwner(userId: string, workspaceId: string) {
    const role = await this.assertMember(userId, workspaceId);
    if (role !== 'owner') throw new ForbiddenException('需要 owner 权限');
  }

  /** 工作区详情（含成员列表） */
  async detail(userId: string, workspaceId: string) {
    await this.assertMember(userId, workspaceId);
    const ws = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: {
        members: {
          include: { user: { select: { id: true, email: true, nickname: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!ws) throw new NotFoundException();
    return {
      id: ws.id,
      name: ws.name,
      ownerId: ws.ownerId,
      createdAt: ws.createdAt,
      members: ws.members.map((m) => ({
        id: m.id,
        userId: m.userId,
        email: m.user.email,
        nickname: m.user.nickname,
        role: m.role,
        createdAt: m.createdAt,
      })),
    };
  }

  /** 邀请新成员（按邮箱），仅 owner */
  async invite(actorId: string, workspaceId: string, email: string, role: WorkspaceRole = 'member') {
    await this.assertOwner(actorId, workspaceId);
    await this.billing.ensureWithinQuota(workspaceId, 'members');
    const target = await this.prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!target) throw new NotFoundException('该邮箱用户不存在');
    if (target.id === actorId) throw new BadRequestException('不能邀请自己');

    try {
      return await this.prisma.workspaceMember.create({
        data: { workspaceId, userId: target.id, role },
      });
    } catch (e: any) {
      // P2002: unique constraint
      if (e.code === 'P2002') throw new ConflictException('该用户已是成员');
      throw e;
    }
  }

  /** 移除成员，仅 owner；不允许移除 owner 自己 */
  async removeMember(actorId: string, workspaceId: string, memberUserId: string) {
    await this.assertOwner(actorId, workspaceId);
    if (memberUserId === actorId) {
      throw new BadRequestException('owner 不能移除自己');
    }
    const ws = await this.prisma.workspace.findUnique({ where: { id: workspaceId } });
    if (!ws) throw new NotFoundException();
    if (memberUserId === ws.ownerId) {
      throw new BadRequestException('不能移除 owner');
    }
    await this.prisma.workspaceMember.deleteMany({
      where: { workspaceId, userId: memberUserId },
    });
  }

  /** 删除整个 workspace（级联删除文档/分片/会话），仅 owner；个人 ws 不允许删 */
  async remove(actorId: string, workspaceId: string) {
    await this.assertOwner(actorId, workspaceId);
    const wsCount = await this.prisma.workspaceMember.count({ where: { userId: actorId } });
    if (wsCount <= 1) throw new BadRequestException('至少保留一个工作区');
    await this.prisma.workspace.delete({ where: { id: workspaceId } });
  }
}
