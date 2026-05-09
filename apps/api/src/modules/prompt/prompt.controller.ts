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
import { UpsertPromptDto } from './dto/upsert-prompt.dto';
import { PromptService } from './prompt.service';

@ApiTags('Prompts')
@ApiBearerAuth('access-token')
@ApiHeader({ name: 'X-Workspace-Id', required: true, description: '当前工作区 ID' })
@Controller('prompts')
@UseGuards(JwtAuthGuard, WorkspaceContextGuard)
export class PromptController {
  constructor(private readonly prompts: PromptService) {}

  @ApiOperation({ summary: '当前工作区的 Prompt 模板列表' })
  @Get()
  list(@Workspace() ws: WorkspaceContext) {
    return this.prompts.list(ws.id);
  }

  @ApiOperation({ summary: '创建 Prompt 模板' })
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Workspace() ws: WorkspaceContext,
    @Body() dto: UpsertPromptDto,
  ) {
    return this.prompts.create(user.id, ws.id, dto);
  }

  @ApiOperation({
    summary: '编辑 Prompt 模板',
    description: '仅创建者或 workspace owner 可修改',
  })
  @Put(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Workspace() ws: WorkspaceContext,
    @Param('id') id: string,
    @Body() dto: UpsertPromptDto,
  ) {
    return this.prompts.update(user.id, ws.id, ws.role, id, dto);
  }

  @ApiOperation({
    summary: '删除 Prompt 模板',
    description: '仅创建者或 workspace owner 可删除',
  })
  @Delete(':id')
  async remove(
    @CurrentUser() user: AuthUser,
    @Workspace() ws: WorkspaceContext,
    @Param('id') id: string,
  ) {
    await this.prompts.remove(user.id, ws.id, ws.role, id);
    return undefined;
  }
}
