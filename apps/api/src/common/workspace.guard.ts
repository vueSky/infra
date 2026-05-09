import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
  createParamDecorator,
} from '@nestjs/common';
import { WorkspaceService, WorkspaceRole } from '../modules/workspace/workspace.service';

export interface WorkspaceContext {
  id: string;
  role: WorkspaceRole;
}

const WS_HEADER = 'x-workspace-id';

/**
 * 解析请求 header `X-Workspace-Id`，校验当前用户在该 workspace 中的角色，
 * 把 { id, role } 注入 req.workspace。需配合 JwtAuthGuard 使用（依赖 req.user）。
 */
@Injectable()
export class WorkspaceContextGuard implements CanActivate {
  constructor(private readonly ws: WorkspaceService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const wsId = req.headers[WS_HEADER] || req.headers[WS_HEADER.toLowerCase()];
    if (!wsId || typeof wsId !== 'string') {
      throw new BadRequestException(`缺少 ${WS_HEADER} 请求头`);
    }
    const user = req.user as { id: string } | undefined;
    if (!user) throw new BadRequestException('未登录');
    const role = await this.ws.assertMember(user.id, wsId);
    req.workspace = { id: wsId, role } satisfies WorkspaceContext;
    return true;
  }
}

export const Workspace = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): WorkspaceContext => {
    const req = ctx.switchToHttp().getRequest();
    return req.workspace as WorkspaceContext;
  },
);
