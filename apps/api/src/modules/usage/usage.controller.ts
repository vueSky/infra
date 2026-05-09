import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { Workspace, WorkspaceContext, WorkspaceContextGuard } from '../../common/workspace.guard';
import { UsageService } from './usage.service';

@ApiTags('Usage')
@ApiBearerAuth('access-token')
@ApiHeader({ name: 'X-Workspace-Id', required: true })
@Controller('usage')
@UseGuards(JwtAuthGuard, WorkspaceContextGuard)
export class UsageController {
  constructor(private readonly usage: UsageService) {}

  @ApiOperation({ summary: '按场景汇总 Token 用量与成本' })
  @Get('summary')
  summary(@Workspace() ws: WorkspaceContext) {
    return this.usage.summary(ws.id);
  }
}
