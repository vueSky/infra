import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { Workspace, WorkspaceContext, WorkspaceContextGuard } from '../../common/workspace.guard';
import { ConnectorService } from './connector.service';
import { UpsertSourceDto } from './dto/upsert-source.dto';

@ApiTags('Sources')
@ApiBearerAuth('access-token')
@ApiHeader({ name: 'X-Workspace-Id', required: true, description: '当前工作区 ID' })
@Controller('sources')
@UseGuards(JwtAuthGuard, WorkspaceContextGuard)
export class ConnectorController {
  constructor(private readonly sources: ConnectorService) {}

  @ApiOperation({ summary: '当前工作区数据源列表（含状态/最近同步时间）' })
  @Get()
  list(@Workspace() ws: WorkspaceContext) {
    return this.sources.list(ws.id);
  }

  @ApiOperation({ summary: '创建数据源' })
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Workspace() ws: WorkspaceContext,
    @Body() dto: UpsertSourceDto,
  ) {
    return this.sources.create(user.id, ws.id, dto);
  }

  @ApiOperation({ summary: '编辑数据源（仅创建者或 ws owner）' })
  @Put(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Workspace() ws: WorkspaceContext,
    @Param('id') id: string,
    @Body() dto: UpsertSourceDto,
  ) {
    return this.sources.update(user.id, ws.id, ws.role, id, dto);
  }

  @ApiOperation({ summary: '删除数据源（其文档保留，sourceId 置空）' })
  @Delete(':id')
  async remove(
    @CurrentUser() user: AuthUser,
    @Workspace() ws: WorkspaceContext,
    @Param('id') id: string,
  ) {
    await this.sources.remove(user.id, ws.id, ws.role, id);
    return undefined;
  }

  @ApiOperation({
    summary: '触发同步（异步）',
    description: '入队后立即返回；增量更新：fingerprint 不变跳过、变化重新 embed、源端删除的本地清理',
  })
  @Post(':id/sync')
  sync(
    @CurrentUser() user: AuthUser,
    @Workspace() ws: WorkspaceContext,
    @Param('id') id: string,
  ) {
    return this.sources.sync(user.id, ws.id, id);
  }

  @ApiOperation({ summary: '数据源最近同步记录' })
  @Get(':id/sync-runs')
  syncRuns(@Workspace() ws: WorkspaceContext, @Param('id') id: string) {
    return this.sources.syncRuns(ws.id, id);
  }
}
