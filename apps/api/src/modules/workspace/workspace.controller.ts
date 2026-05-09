import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { CreateWorkspaceDto } from './dto/create-workspace.dto';
import { InviteMemberDto } from './dto/invite-member.dto';
import { WorkspaceService } from './workspace.service';

@ApiTags('Workspace')
@ApiBearerAuth('access-token')
@Controller('workspaces')
@UseGuards(JwtAuthGuard)
export class WorkspaceController {
  constructor(private readonly ws: WorkspaceService) {}

  @ApiOperation({ summary: '我加入的工作区列表（含角色）' })
  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.ws.listMine(user.id);
  }

  @ApiOperation({ summary: '创建工作区，自己默认为 owner' })
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateWorkspaceDto) {
    return this.ws.create(user.id, dto.name);
  }

  @ApiOperation({ summary: '工作区详情（含成员列表）' })
  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.ws.detail(user.id, id);
  }

  @ApiOperation({ summary: '邀请成员（按邮箱），仅 owner' })
  @Post(':id/members')
  invite(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: InviteMemberDto) {
    return this.ws.invite(user.id, id, dto.email, dto.role);
  }

  @ApiOperation({ summary: '移除成员，仅 owner' })
  @Delete(':id/members/:userId')
  async removeMember(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('userId') userId: string,
  ) {
    await this.ws.removeMember(user.id, id, userId);
    return undefined;
  }

  @ApiOperation({ summary: '删除工作区（级联清除其下文档/分片/会话）' })
  @Delete(':id')
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.ws.remove(user.id, id);
    return undefined;
  }
}
