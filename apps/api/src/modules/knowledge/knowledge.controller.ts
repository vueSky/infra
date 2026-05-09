import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { Workspace, WorkspaceContext, WorkspaceContextGuard } from '../../common/workspace.guard';
import { KnowledgeService } from './knowledge.service';
import { SearchChunksDto } from './dto/search-chunks.dto';

@ApiTags('Knowledge')
@ApiBearerAuth('access-token')
@ApiHeader({ name: 'X-Workspace-Id', required: true, description: '当前工作区 ID' })
@Controller('knowledge')
@UseGuards(JwtAuthGuard, WorkspaceContextGuard)
export class KnowledgeController {
  constructor(private readonly knowledge: KnowledgeService) {}

  @ApiOperation({ summary: '当前工作区文档列表（含状态、上传者）' })
  @Get('documents')
  documents(@Workspace() ws: WorkspaceContext) {
    return this.knowledge.listDocuments(ws.id);
  }

  @ApiOperation({
    summary: '上传文档（异步入库）到当前工作区',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary', description: '.txt / .md / .pdf，≤ 20MB' },
      },
      required: ['file'],
    },
  })
  @Post('documents')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }))
  upload(
    @CurrentUser() user: AuthUser,
    @Workspace() ws: WorkspaceContext,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.knowledge.ingest(user.id, ws.id, file);
  }

  @ApiOperation({ summary: '文档详情（必须在当前工作区）' })
  @Get('documents/:id')
  detail(@Workspace() ws: WorkspaceContext, @Param('id') id: string) {
    return this.knowledge.getDocument(ws.id, id);
  }

  @ApiOperation({ summary: '文档分片列表' })
  @Get('documents/:id/chunks')
  chunks(@Workspace() ws: WorkspaceContext, @Param('id') id: string) {
    return this.knowledge.listChunks(ws.id, id);
  }

  @ApiOperation({ summary: '在指定文档内做调优检索' })
  @Post('documents/:id/search')
  search(
    @Workspace() ws: WorkspaceContext,
    @Param('id') id: string,
    @Body() dto: SearchChunksDto,
  ) {
    return this.knowledge.searchInDocument(ws.id, id, dto.query, dto.topK, dto.minScore);
  }

  @ApiOperation({
    summary: '删除文档',
    description: 'workspace owner 可删任意；普通成员仅能删自己上传的',
  })
  @Delete('documents/:id')
  async remove(
    @CurrentUser() user: AuthUser,
    @Workspace() ws: WorkspaceContext,
    @Param('id') id: string,
  ) {
    await this.knowledge.remove(user.id, ws.id, ws.role, id);
    return undefined;
  }
}
