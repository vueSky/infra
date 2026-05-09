import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { WorkspaceRole } from '../workspace/workspace.service';

@Injectable()
export class PromptService {
  constructor(private readonly prisma: PrismaService) {}

  /** 当前 workspace 内所有模板，附带创建者信息 */
  list(workspaceId: string) {
    return this.prisma.promptTemplate.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      include: { owner: { select: { id: true, email: true, nickname: true } } },
    });
  }

  /** 创建模板：当前用户记为 owner */
  create(
    userId: string,
    workspaceId: string,
    input: { name: string; description?: string; systemPrompt: string },
  ) {
    return this.prisma.promptTemplate.create({
      data: {
        ownerId: userId,
        workspaceId,
        name: input.name.trim(),
        description: (input.description ?? '').trim(),
        systemPrompt: input.systemPrompt,
      },
    });
  }

  /** 编辑模板：仅创建者或 workspace owner */
  async update(
    userId: string,
    workspaceId: string,
    role: WorkspaceRole,
    id: string,
    input: { name: string; description?: string; systemPrompt: string },
  ) {
    const tpl = await this.prisma.promptTemplate.findFirst({ where: { id, workspaceId } });
    if (!tpl) throw new NotFoundException('模板不存在');
    if (role !== 'owner' && tpl.ownerId !== userId) {
      throw new ForbiddenException('仅创建者或 workspace owner 可修改');
    }
    return this.prisma.promptTemplate.update({
      where: { id },
      data: {
        name: input.name.trim(),
        description: (input.description ?? '').trim(),
        systemPrompt: input.systemPrompt,
      },
    });
  }

  /** 删除模板：仅创建者或 workspace owner */
  async remove(userId: string, workspaceId: string, role: WorkspaceRole, id: string) {
    const tpl = await this.prisma.promptTemplate.findFirst({ where: { id, workspaceId } });
    if (!tpl) throw new NotFoundException('模板不存在');
    if (role !== 'owner' && tpl.ownerId !== userId) {
      throw new ForbiddenException('仅创建者或 workspace owner 可删除');
    }
    await this.prisma.promptTemplate.delete({ where: { id } });
  }

  /** 仅作为 ChatService 内部调用：在 workspace 范围内取模板，校验存在 */
  async getInWorkspace(workspaceId: string, id: string) {
    const tpl = await this.prisma.promptTemplate.findFirst({ where: { id, workspaceId } });
    if (!tpl) throw new NotFoundException('模板不存在或不属于当前工作区');
    return tpl;
  }
}
