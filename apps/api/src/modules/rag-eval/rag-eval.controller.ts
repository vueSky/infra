import { Body, Controller, Delete, Get, Param, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../../common/current-user.decorator';
import { JwtAuthGuard } from '../../common/jwt-auth.guard';
import { Workspace, WorkspaceContext, WorkspaceContextGuard } from '../../common/workspace.guard';
import { BillingService } from '../billing/billing.service';
import { RunEvalDto, UpsertEvalCaseDto, UpsertEvalSetDto } from './dto';
import { RagEvalService } from './rag-eval.service';

@ApiTags('RAG Eval')
@ApiBearerAuth('access-token')
@ApiHeader({ name: 'X-Workspace-Id', required: true })
@Controller('rag-evals')
@UseGuards(JwtAuthGuard, WorkspaceContextGuard)
export class RagEvalController {
  constructor(
    private readonly evals: RagEvalService,
    private readonly billing: BillingService,
  ) {}

  @Get()
  list(@Workspace() ws: WorkspaceContext) {
    return this.evals.listSets(ws.id);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Workspace() ws: WorkspaceContext,
    @Body() dto: UpsertEvalSetDto,
  ) {
    return this.billing.assertFeatureEnabled(ws.id, 'ragEvals').then(() =>
      this.evals.createSet(user.id, ws.id, dto),
    );
  }

  @Get(':id')
  detail(@Workspace() ws: WorkspaceContext, @Param('id') id: string) {
    return this.evals.detail(ws.id, id);
  }

  @Put(':id')
  update(@Workspace() ws: WorkspaceContext, @Param('id') id: string, @Body() dto: UpsertEvalSetDto) {
    return this.evals.updateSet(ws.id, id, dto);
  }

  @Delete(':id')
  async remove(@Workspace() ws: WorkspaceContext, @Param('id') id: string) {
    await this.evals.removeSet(ws.id, id);
    return undefined;
  }

  @Post(':id/cases')
  createCase(
    @Workspace() ws: WorkspaceContext,
    @Param('id') id: string,
    @Body() dto: UpsertEvalCaseDto,
  ) {
    return this.evals.createCase(ws.id, id, dto);
  }

  @Put(':id/cases/:caseId')
  updateCase(
    @Workspace() ws: WorkspaceContext,
    @Param('id') id: string,
    @Param('caseId') caseId: string,
    @Body() dto: UpsertEvalCaseDto,
  ) {
    return this.evals.updateCase(ws.id, id, caseId, dto);
  }

  @Delete(':id/cases/:caseId')
  async removeCase(
    @Workspace() ws: WorkspaceContext,
    @Param('id') id: string,
    @Param('caseId') caseId: string,
  ) {
    await this.evals.removeCase(ws.id, id, caseId);
    return undefined;
  }

  @ApiOperation({ summary: '同步运行一次 RAG 召回评测' })
  @Post(':id/runs')
  run(
    @CurrentUser() user: AuthUser,
    @Workspace() ws: WorkspaceContext,
    @Param('id') id: string,
    @Body() dto: RunEvalDto,
  ) {
    return this.billing.assertFeatureEnabled(ws.id, 'ragEvals').then(() =>
      this.evals.run(user.id, ws.id, id, dto),
    );
  }

  @Get('runs/:runId')
  runDetail(@Workspace() ws: WorkspaceContext, @Param('runId') runId: string) {
    return this.evals.runDetail(ws.id, runId);
  }
}
